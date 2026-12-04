import { app } from 'electron';
import path from 'path';

/** YouTube video ids are 11 chars of [A-Za-z0-9_-]. */
export const isValidVideoId = (videoId: string) => /^[\w-]{11}$/.test(videoId);

export const getPreviewCacheDir = () => path.join(app.getPath('userData'), 'preview-cache');

/** Where the cached audio of a YouTube video lives (it may not exist yet). */
export const getPreviewCachePath = (videoId: string) =>
    path.join(getPreviewCacheDir(), `${videoId}.m4a`);
