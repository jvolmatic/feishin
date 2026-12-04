import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { api } from '/@/renderer/api';
import { TranscodingConfig } from '/@/renderer/store';
import { logger } from '/@/renderer/utils/logger';
import { toast } from '/@/shared/components/toast/toast';
import { QueueSong } from '/@/shared/types/domain-types';
import { getExternalVideoId, isExternalSongId } from '/@/shared/utils/external-song';

/**
 * A song only on YouTube Music plays from the local preview cache, or streams from YouTube
 * while it is being cached. mpv takes the file path or stream URL as is; the web player loads
 * both through the `feishin-media` protocol.
 */
const getExternalSongUrl = async (song: QueueSong, forMpv: boolean) => {
    const videoId = getExternalVideoId(song.id);
    const result = await window.api.preview.resolve(videoId);
    if (result.path) return forMpv ? result.path : `feishin-media://cache/${videoId}.m4a`;
    if (result.url) return forMpv ? result.url : `feishin-media://stream/${videoId}`;

    logger.error('Failed to load external song', { error: result.error, videoId });
    toast.error({ message: result.error, title: song.name });
    throw new Error(result.error);
};

export function useSongUrl(
    song: QueueSong | undefined,
    current: boolean,
    transcode: Partial<TranscodingConfig>,
): string | undefined {
    const prior = useRef(['', '']);
    const shouldReusePrior = Boolean(
        song?._serverId && current && prior.current[0] === song._uniqueId && prior.current[1],
    );

    const { data: queryStreamUrl } = useQuery({
        enabled: Boolean(song?._serverId) && !shouldReusePrior,
        queryFn: () =>
            isExternalSongId(song!.id)
                ? getExternalSongUrl(song!, false)
                : api.controller.getStreamUrl({
                      apiClientProps: { serverId: song!._serverId },
                      query: {
                          bitrate: transcode.bitrate,
                          format: transcode.format,
                          id: song!.id,
                          maxSampleRate: transcode.maxSampleRate,
                          transcode: transcode.enabled ?? false,
                      },
                  }),
        queryKey: [
            song?._serverId,
            'stream-url',
            song?.id,
            shouldReusePrior ? 'reuse-prior' : transcode.bitrate,
            shouldReusePrior ? 'reuse-prior' : transcode.format,
            shouldReusePrior ? 'reuse-prior' : transcode.maxSampleRate,
            shouldReusePrior ? 'reuse-prior' : transcode.enabled,
        ] as const,
        // A failed yt-dlp fetch is not worth repeating (and toasting) three more times.
        retry: isExternalSongId(song?.id) ? false : undefined,
        staleTime: 60 * 1000,
    });

    useEffect(() => {
        if (!song?._serverId) {
            prior.current = ['', ''];
            return;
        }

        if (!queryStreamUrl) {
            return;
        }

        // Save resolved URL to avoid restarting current track on transcode setting changes.
        prior.current = [song._uniqueId, queryStreamUrl];
    }, [song?._serverId, song?._uniqueId, queryStreamUrl]);

    useEffect(() => {
        if (!song?._serverId) {
            prior.current = ['', ''];
        }
    }, [song?._serverId]);

    return shouldReusePrior ? prior.current[1] : queryStreamUrl;
}

export const getSongUrl = async (
    song: QueueSong,
    transcode: Partial<TranscodingConfig>,
    skipAutoTranscode?: boolean,
    forRenderer?: boolean,
    startTime?: number,
) => {
    if (isExternalSongId(song.id)) return getExternalSongUrl(song, !forRenderer);

    const url = await api.controller.getStreamUrl({
        apiClientProps: { serverId: song._serverId },
        query: {
            bitrate: transcode.bitrate,
            container: song.container,
            format: transcode.format,
            forRenderer,
            id: song.id,
            maxSampleRate: transcode.maxSampleRate,
            sampleRate: song.sampleRate,
            skipAutoTranscode,
            startTime,
            transcode: transcode.enabled ?? false,
        },
    });

    return url;
};
