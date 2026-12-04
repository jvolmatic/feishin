import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { ArtistTopSongsTable } from '/@/renderer/features/artists/components/artist-top-songs-table';
import { buildExternalSong } from '/@/renderer/features/artists/utils/external-songs';
import { searchQueries } from '/@/renderer/features/search/api/search-api';
import { songsQueries } from '/@/renderer/features/songs/api/songs-api';
import { useCurrentServer } from '/@/renderer/store';
import { Spinner } from '/@/shared/components/spinner/spinner';
import { Song, SongListSort, SortOrder } from '/@/shared/types/domain-types';
import { normalizeTitle } from '/@/shared/utils/track-title';

const normalizeName = (name: string) => name.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

const songKey = (title: string, artist: string) =>
    `${normalizeTitle(title)}|${normalizeName(artist)}`;

/** Library songs first, then YouTube Music songs that are not already in the library. */
export const SongSearchTable = ({ searchTerm }: { searchTerm: string }) => {
    const server = useCurrentServer();

    const localQuery = useQuery(
        songsQueries.list({
            query: {
                limit: 100,
                searchTerm,
                sortBy: SongListSort.NAME,
                sortOrder: SortOrder.ASC,
                startIndex: 0,
            },
            serverId: server?.id,
        }),
    );
    const externalQuery = useQuery(searchQueries.externalSongs(searchTerm));

    const songs = useMemo<Song[]>(() => {
        const local = localQuery.data?.items ?? [];
        const known = new Set(local.map((song) => songKey(song.name, song.artistName)));
        // A found song by an artist already in the library links to that artist's page.
        const libraryArtistIds = new Map(
            local.flatMap((song) => song.artists.map((a) => [normalizeName(a.name), a.id])),
        );

        const external = (externalQuery.data ?? [])
            .filter((song) => !known.has(songKey(song.title, song.artistName)))
            .map((song) =>
                buildExternalSong({
                    ...song,
                    artistId:
                        libraryArtistIds.get(normalizeName(song.artistName)) ??
                        `external:${song.artistName}`,
                }),
            );

        return [...local, ...external];
    }, [externalQuery.data, localQuery.data]);

    if (localQuery.isLoading) return <Spinner container />;

    return <ArtistTopSongsTable fill songs={songs} />;
};
