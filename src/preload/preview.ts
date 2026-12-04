import { ipcRenderer } from 'electron';

/**
 * How to play a YouTube video: the absolute `path` of its cached audio, or a stream `url` while
 * it is being cached; `error` when neither works.
 */
const resolve = (videoId: string): Promise<{ error?: string; path?: string; url?: string }> =>
    ipcRenderer.invoke('preview-resolve', videoId);

const getCacheSize = (): Promise<number> => ipcRenderer.invoke('preview-cache-size');

const clearCache = (): Promise<void> => ipcRenderer.invoke('preview-cache-clear');

export const preview = { clearCache, getCacheSize, resolve };
