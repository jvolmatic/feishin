import { useTranslation } from 'react-i18next';

import {
    startAlbumDownload,
    useDownloadStore,
} from '/@/renderer/features/artists/store/download.store';
import { searchQueries } from '/@/renderer/features/search/api/search-api';
import { DownloadTagsModal } from '/@/renderer/features/tag-editor/components/download-tags-modal';
import { queryClient } from '/@/renderer/lib/react-query';
import { logger } from '/@/renderer/utils/logger';
import { openModal } from '/@/shared/components/modal/modal';
import { Album, ExternalAlbumTrack } from '/@/shared/types/domain-types';
import { DownloadAlbumRequest, DownloadTrack } from '/@/shared/types/download';

export interface ExternalDownloadTarget {
    album: string;
    artist: string;
    artistId?: string;
    id: string;
    year?: null | number;
}

export const albumToDownloadTarget = (album: Album): ExternalDownloadTarget => ({
    album: album.name,
    artist: album.albumArtistName,
    artistId: album.albumArtists[0]?.id,
    id: album.id,
    year: album.releaseYear,
});

export const trackDownloadId = (albumId: string, trackNumber: number) =>
    `${albumId}:track:${trackNumber}`;

/**
 * The album's videos, the same ones its tracks play from, so the download matches what was
 * listened to and reuses the preview cache. Undefined when a track has no known video: the
 * album is then looked up on YouTube Music as a whole.
 */
const resolveAlbumTracks = async (
    target: ExternalDownloadTarget,
    items?: number[],
): Promise<DownloadTrack[] | undefined> => {
    try {
        const tracks = (
            await queryClient.fetchQuery(
                searchQueries.externalAlbumTracks(target.id, target.album, target.artist),
            )
        ).filter((track) => !items?.length || items.includes(track.number));
        if (!tracks.length || tracks.some((track) => !track.videoId)) return undefined;
        return tracks.map(({ number, title, videoId }) => ({ number, title, videoId: videoId! }));
    } catch (error) {
        logger.warn('Could not resolve album tracks, downloading the album playlist', { error });
        return undefined;
    }
};

/** Opens the tag modal, then starts the download. `extra` narrows it to some of the album's tracks. */
export const openDownloadModal = (
    target: ExternalDownloadTarget,
    title: string,
    extra: Pick<
        DownloadAlbumRequest,
        'items' | 'onlyTitles' | 'skipTitles' | 'tracks' | 'videoId'
    > & {
        id?: string;
    } = {},
) =>
    openModal({
        children: (
            <DownloadTagsModal
                album={target.album}
                artist={target.artist}
                onSubmit={async (genres) =>
                    startAlbumDownload(
                        {
                            album: target.album,
                            artist: target.artist,
                            genres,
                            year: target.year,
                            ...extra,
                            id: extra.id ?? target.id,
                            tracks:
                                extra.tracks ??
                                (extra.videoId
                                    ? undefined
                                    : await resolveAlbumTracks(target, extra.items)),
                        },
                        target.artistId,
                    )
                }
                submitLabel={title}
            />
        ),
        title,
    });

export const isDownloadActive = (stage?: string) =>
    stage !== undefined && stage !== 'error' && stage !== 'done';

export const useExternalAlbumDownload = (target: ExternalDownloadTarget) => {
    const { t } = useTranslation();
    const downloadProgress = useDownloadStore((state) => state.downloads[target.id]?.progress);
    // A failed download stays in the store as history, but the card goes back to idle.
    const isDownloading = isDownloadActive(downloadProgress?.stage);

    const handleDownload = (extra?: Parameters<typeof openDownloadModal>[2]) =>
        openDownloadModal(
            target,
            t(extra?.items ? 'download.missingAction' : 'download.action'),
            extra,
        );

    const handleDownloadTrack = (track: ExternalAlbumTrack) => {
        const id = trackDownloadId(target.id, track.number);
        if (isDownloadActive(useDownloadStore.getState().downloads[id]?.progress.stage)) return;
        openDownloadModal(target, t('download.trackAction'), {
            id,
            items: [track.number],
            onlyTitles: [track.title],
            // The exact video the track plays from, when known.
            tracks: track.videoId
                ? [{ number: track.number, title: track.title, videoId: track.videoId }]
                : undefined,
        });
    };

    return { downloadProgress, handleDownload, handleDownloadTrack, isDownloading };
};
