import { generatePath } from 'react-router';

import { SongWithExternalPlays } from '/@/renderer/features/albums/hooks/use-album-track-plays';
import {
    openDownloadModal,
    trackDownloadId,
} from '/@/renderer/features/artists/hooks/use-external-album-download';
import { searchQueries } from '/@/renderer/features/search/api/search-api';
import { queryClient } from '/@/renderer/lib/react-query';
import { AppRoute } from '/@/renderer/router/routes';
import { useAuthStore } from '/@/renderer/store';
import { getAlbumArtistPath } from '/@/renderer/utils/external-album';
import { Album, ExternalAlbumTrack, LibraryItem, Song } from '/@/shared/types/domain-types';
import { externalSongId } from '/@/shared/utils/external-song';

/**
 * A song only on YouTube Music, shaped as a library song: it plays from the local preview cache
 * and `_download` holds what is needed to download that same video into the library.
 */
export type ExternalSong = SongWithExternalPlays & {
    _download: {
        album: string;
        /** The album the song belongs to, so a download is tracked under the album's id. */
        albumId?: string;
        artistId: string;
        artistName: string;
        trackNumber?: number;
        videoId: string;
        year?: null | number;
    };
};

export const isExternalSong = (item: unknown): item is ExternalSong =>
    Boolean((item as ExternalSong | undefined)?._download);

/** Location state asking an artist page to open one of its albums once it is listed. */
export interface ExpandAlbumState {
    expandAlbum: string;
}

/**
 * Where a song's album name links to. An album only on YouTube Music has no page of its own,
 * so it opens on its artist's page instead. Undefined when there is nothing to open.
 */
export const getSongAlbumLink = (
    song: Song | undefined,
): undefined | { state?: ExpandAlbumState; to: string } => {
    if (isExternalSong(song)) {
        return song.album
            ? {
                  state: { expandAlbum: song.album },
                  to: getAlbumArtistPath(song._download.artistId),
              }
            : undefined;
    }
    return song?.albumId
        ? { to: generatePath(AppRoute.LIBRARY_ALBUMS_DETAIL, { albumId: song.albumId }) }
        : undefined;
};

interface ExternalSongInput {
    album: null | string;
    albumId?: string;
    artistId: string;
    artistName: string;
    duration: null | number;
    imageUrl: null | string;
    plays?: null | number;
    title: string;
    trackNumber?: number;
    videoId: string;
    year?: null | number;
}

export const buildExternalSong = (input: ExternalSongInput): ExternalSong => {
    const server = useAuthStore.getState().currentServer;
    // An `external:<name>` artist links to the page of an artist not in the library.
    const artists = [
        {
            id: input.artistId,
            imageId: null,
            imageUrl: null,
            name: input.artistName,
            userFavorite: false,
            userRating: null,
        },
    ];

    return {
        _download: {
            // A single has no album: it is filed as its own one-song album.
            album: input.album || input.title,
            albumId: input.albumId,
            artistId: input.artistId,
            artistName: input.artistName,
            trackNumber: input.trackNumber,
            videoId: input.videoId,
            year: input.year,
        },
        _itemType: LibraryItem.SONG,
        _serverId: server?.id ?? '',
        _serverType: server?.type,
        album: input.album,
        albumArtistName: input.artistName,
        albumArtists: artists,
        albumId: '',
        artistName: input.artistName,
        artists,
        duration: input.duration ? input.duration * 1000 : null,
        externalPlays: input.plays ?? undefined,
        genres: [],
        id: externalSongId(input.videoId),
        imageId: null,
        imageUrl: input.imageUrl,
        name: input.title,
        trackNumber: input.trackNumber,
    } as unknown as ExternalSong;
};

/** The playable tracks of an external album (tracks with no known video are left out). */
export const externalTracksToSongs = (album: Album, tracks: ExternalAlbumTrack[]) =>
    tracks
        .filter((track) => track.videoId)
        .map((track) =>
            buildExternalSong({
                album: album.name,
                albumId: album.id,
                artistId: album.albumArtists[0]?.id ?? `external:${album.albumArtistName}`,
                artistName: album.albumArtistName,
                duration: track.duration ?? null,
                imageUrl: album.imageUrl,
                title: track.title,
                trackNumber: track.number,
                videoId: track.videoId!,
                year: album.releaseYear,
            }),
        );

export const fetchExternalAlbumSongs = async (album: Album) =>
    externalTracksToSongs(
        album,
        await queryClient.fetchQuery(
            searchQueries.externalAlbumTracks(album.id, album.name, album.albumArtistName),
        ),
    );

/** The id its download progress is tracked under: an album track shares it with the album view. */
export const externalSongDownloadId = ({ _download: info, id }: ExternalSong) =>
    info.albumId && info.trackNumber ? trackDownloadId(info.albumId, info.trackNumber) : id;

/** Downloads the exact video that is played, reusing the preview cache when it is there. */
export const downloadExternalSong = (song: ExternalSong, title: string) => {
    const { _download: info } = song;
    openDownloadModal(
        {
            album: info.album,
            artist: info.artistName,
            artistId: info.artistId,
            id: song.id,
            year: info.year,
        },
        title,
        {
            id: externalSongDownloadId(song),
            tracks: [{ number: info.trackNumber, title: song.name, videoId: info.videoId }],
        },
    );
};
