import { ipcMain, net } from 'electron';
import { createReadStream, promises as fs } from 'fs';
import path from 'path';
import { Readable } from 'stream';

import { getConfig, run, ytdlpAudioArgs, ytdlpBaseArgs } from '../download';
import { getPreviewCacheDir, getPreviewCachePath, isValidVideoId } from './cache-path';

import log from '/@/main/logger';

// Songs being fetched, so the current and next track (or repeat clicks) never download twice.
const inFlight = new Map<string, Promise<string>>();

const listCache = async () => {
    const dir = getPreviewCacheDir();
    const names = await fs.readdir(dir).catch(() => [] as string[]);
    const files = await Promise.all(
        names
            .filter((name) => name.endsWith('.m4a'))
            .map(async (name) => {
                const file = path.join(dir, name);
                const stat = await fs.stat(file).catch(() => null);
                return stat ? { file, mtime: stat.mtimeMs, size: stat.size } : null;
            }),
    );
    return files.filter((f) => f !== null);
};

/** Drops the least recently played songs until the cache fits its size cap. */
const evict = async (keep: string) => {
    const maxBytes = Math.max(0, getConfig().previewCacheMaxMb) * 1024 * 1024;
    const files = (await listCache()).sort((a, b) => a.mtime - b.mtime);
    let total = files.reduce((sum, f) => sum + f.size, 0);

    for (const { file, size } of files) {
        if (total <= maxBytes) break;
        if (file === keep) continue;
        await fs.rm(file, { force: true });
        total -= size;
        log.debug('Evicted preview cache file', { file });
    }
};

const fetchToCache = async (videoId: string) => {
    const config = getConfig();
    const dest = getPreviewCachePath(videoId);
    // yt-dlp post-processes the file in place, so it is built aside and moved in when complete.
    const work = await fs.mkdtemp(path.join(getPreviewCacheDir(), `.${videoId}-`));

    try {
        log.info('Caching preview', { videoId });
        await run(config.ytdlpPath || 'yt-dlp', [
            ...ytdlpAudioArgs(config),
            '--no-playlist',
            '-o',
            path.join(work, `${videoId}.%(ext)s`),
            `https://music.youtube.com/watch?v=${videoId}`,
        ]);
        await fs.rename(path.join(work, `${videoId}.m4a`), dest);
    } finally {
        await fs.rm(work, { force: true, recursive: true });
    }

    return dest;
};

/** Absolute path of the cached audio of a video, downloading it first when needed. */
export const resolvePreview = async (videoId: string): Promise<string> => {
    if (!isValidVideoId(videoId)) throw new Error(`Invalid video id: ${videoId}`);

    const pending = inFlight.get(videoId);
    if (pending) return pending;

    const file = getPreviewCachePath(videoId);
    const promise = (async () => {
        await fs.mkdir(getPreviewCacheDir(), { recursive: true });
        try {
            const now = new Date();
            // Touching the file marks it recently played for eviction.
            await fs.utimes(file, now, now);
        } catch {
            await fetchToCache(videoId);
        }
        await evict(file).catch((error) => log.warn('Preview cache eviction failed', error));
        return file;
    })().finally(() => inFlight.delete(videoId));

    inFlight.set(videoId, promise);
    return promise;
};

// Direct stream URLs by video; they expire after a few hours.
const streams = new Map<string, Promise<{ expires: number; url: string }>>();

/**
 * A URL that plays a song straight from YouTube while its cache copy is being fetched.
 * The android_vr client's combined format (AAC audio plus a tiny video track) is served at once,
 * where the audio-only format the cache uses only becomes available after a ~20 s wait.
 */
const getStreamUrl = async (videoId: string): Promise<string> => {
    const cached = await streams.get(videoId)?.catch(() => undefined);
    // Margin so a song started now does not expire halfway through.
    if (cached && cached.expires - Date.now() > 10 * 60 * 1000) return cached.url;

    const promise = (async () => {
        const config = getConfig();
        const { stdout } = await run(config.ytdlpPath || 'yt-dlp', [
            ...ytdlpBaseArgs(config),
            '--extractor-args',
            'youtube:player_client=android_vr',
            '-f',
            'b[acodec^=mp4a][protocol^=http]',
            '--no-playlist',
            '--print',
            '%(url)s',
            `https://music.youtube.com/watch?v=${videoId}`,
        ]);
        const url = stdout.trim().split('\n').pop() ?? '';
        if (!url.startsWith('http')) throw new Error('yt-dlp returned no stream URL');
        const expire = Number(new URL(url).searchParams.get('expire')) * 1000;
        return { expires: expire || Date.now() + 60 * 60 * 1000, url };
    })();

    streams.set(videoId, promise);
    promise.catch(() => streams.delete(videoId));
    return (await promise).url;
};

/** Forwards the web player's (range) requests to YouTube, adding the CORS header it needs. */
const proxyStream = async (videoId: string, request: Request): Promise<Response> => {
    const range = request.headers.get('range');
    const fetchUpstream = async () =>
        net.fetch(await getStreamUrl(videoId), { headers: range ? { Range: range } : {} });

    let upstream = await fetchUpstream();
    if (upstream.status === 403) {
        // The URL went stale (expired or revoked): resolve a new one once.
        streams.delete(videoId);
        upstream = await fetchUpstream();
    }

    const headers = new Headers({ 'Access-Control-Allow-Origin': '*' });
    for (const key of ['accept-ranges', 'content-length', 'content-range', 'content-type']) {
        const value = upstream.headers.get(key);
        if (value) headers.set(key, value);
    }
    return new Response(upstream.body, { headers, status: upstream.status });
};

/**
 * Serves songs to the web player: `feishin-media://cache/<videoId>.m4a` from the preview cache,
 * `feishin-media://stream/<videoId>` straight from YouTube. Cache range requests are answered
 * by hand so seeking works.
 */
export const handlePreviewRequest = async (request: Request): Promise<Response> => {
    const { host, pathname } = new URL(request.url);
    const videoId = path.basename(pathname, '.m4a');
    if (!isValidVideoId(videoId)) return new Response(null, { status: 404 });

    if (host === 'stream') {
        try {
            return await proxyStream(videoId, request);
        } catch (error) {
            log.error('Preview stream failed', { error, videoId });
            return new Response(null, { status: 502 });
        }
    }

    const file = getPreviewCachePath(videoId);
    const stat = await fs.stat(file).catch(() => null);
    if (!stat) return new Response(null, { status: 404 });

    // The web player loads audio with crossOrigin="anonymous" to feed WebAudio.
    const headers = {
        'Accept-Ranges': 'bytes',
        'Access-Control-Allow-Origin': '*',
        'Content-Type': 'audio/mp4',
    };
    const range = request.headers.get('range')?.match(/bytes=(\d*)-(\d*)/);
    if (!range) {
        return new Response(toWeb(createReadStream(file)), {
            headers: { ...headers, 'Content-Length': String(stat.size) },
        });
    }

    const start = range[1] ? Number(range[1]) : Math.max(0, stat.size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), stat.size - 1) : stat.size - 1;
    if (start > end) {
        return new Response(null, {
            headers: { 'Content-Range': `bytes */${stat.size}` },
            status: 416,
        });
    }

    return new Response(toWeb(createReadStream(file, { end, start })), {
        headers: {
            ...headers,
            'Content-Length': String(end - start + 1),
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        },
        status: 206,
    });
};

const toWeb = (stream: ReturnType<typeof createReadStream>) =>
    Readable.toWeb(stream) as unknown as ReadableStream;

/**
 * How to play a song: `path` when it is cached, otherwise a stream `url` while the cache copy
 * is fetched in the background (a download then reuses it, and so does the next play).
 */
const resolvePlayback = async (videoId: string): Promise<{ path?: string; url?: string }> => {
    if (!isValidVideoId(videoId)) throw new Error(`Invalid video id: ${videoId}`);

    const isCached = await fs
        .access(getPreviewCachePath(videoId))
        .then(() => true)
        .catch(() => false);
    if (isCached) return { path: await resolvePreview(videoId) };

    const caching = resolvePreview(videoId);
    caching.catch((error) => log.warn('Background preview caching failed', { error, videoId }));

    try {
        return { url: await getStreamUrl(videoId) };
    } catch (error) {
        log.warn('Preview stream unavailable, waiting for the cache', { error, videoId });
        return { path: await caching };
    }
};

ipcMain.handle('preview-resolve', async (_event, videoId: string) => {
    try {
        return await resolvePlayback(videoId);
    } catch (error) {
        log.error('Preview caching failed', { error, videoId });
        return { error: error instanceof Error ? error.message : String(error) };
    }
});

ipcMain.handle('preview-cache-size', async () =>
    (await listCache()).reduce((sum, f) => sum + f.size, 0),
);

ipcMain.handle('preview-cache-clear', async () => {
    await fs.rm(getPreviewCacheDir(), { force: true, recursive: true });
});
