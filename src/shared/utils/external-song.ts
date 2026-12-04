/** Songs that are only on YouTube Music: they play from the local preview cache. */
const EXTERNAL_SONG_PREFIX = 'external:youtube-music:song:';

export const externalSongId = (videoId: string) => `${EXTERNAL_SONG_PREFIX}${videoId}`;

export const isExternalSongId = (id: null | string | undefined): id is string =>
    Boolean(id?.startsWith(EXTERNAL_SONG_PREFIX));

export const getExternalVideoId = (id: string) => id.slice(EXTERNAL_SONG_PREFIX.length);
