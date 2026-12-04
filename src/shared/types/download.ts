export interface DownloadAlbumRequest {
    album: string;
    artist: string;
    /** Genres written to every downloaded song. */
    genres?: string[];
    id: string;
    /** 1-based album track numbers to download. All tracks when omitted. */
    items?: number[];
    /** Only tracks with these titles are kept (guards `items` against numbering differences). */
    onlyTitles?: string[];
    /** Tracks with these titles are dropped (already in the library). */
    skipTitles?: string[];
    /**
     * The exact YouTube videos to download (the ones played as previews), taken through the
     * preview cache so a song already listened to is not fetched again. Overrides `items`.
     */
    tracks?: DownloadTrack[];
    /** Downloads this single YouTube video instead of looking the album up. */
    videoId?: string;
    year?: null | number;
}

export interface DownloadProgress {
    done?: number;
    error?: string;
    /** Album folder relative to the library root (set on `done`), used to scan only that folder. */
    folder?: string;
    id: string;
    /** Videos yt-dlp reported unavailable and skipped (set on `done`). */
    skipped?: number;
    // 'scanning' is renderer-only: the download is done and the server library is updating.
    stage: 'done' | 'downloading' | 'error' | 'processing' | 'resolving' | 'scanning' | 'uploading';
    total?: number;
}

export interface DownloadTrack {
    /** Album track number, written to the track tag. */
    number?: number;
    /** Lets tracks be filtered by `skipTitles`/`onlyTitles` before they are fetched. */
    title?: string;
    videoId: string;
}
