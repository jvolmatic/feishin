import { useQuery } from '@tanstack/react-query';
import isElectron from 'is-electron';
import { ReactNode, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import styles from './album-artist-detail-content.module.css';

import { useDefaultItemListControls } from '/@/renderer/components/item-list/helpers/item-list-controls';
import { useItemListColumnReorder } from '/@/renderer/components/item-list/helpers/use-item-list-column-reorder';
import { useItemListColumnResize } from '/@/renderer/components/item-list/helpers/use-item-list-column-resize';
import { SONG_TABLE_COLUMNS } from '/@/renderer/components/item-list/item-table-list/default-columns';
import { ItemTableList } from '/@/renderer/components/item-list/item-table-list/item-table-list';
import {
    ItemTableListColumn,
    TableColumnContainer,
} from '/@/renderer/components/item-list/item-table-list/item-table-list-column';
import { ItemControls, ItemTableListColumnConfig } from '/@/renderer/components/item-list/types';
import { SongWithExternalPlays } from '/@/renderer/features/albums/hooks/use-album-track-plays';
import {
    isDownloadActive,
    openDownloadModal,
} from '/@/renderer/features/artists/hooks/use-external-album-download';
import {
    getDownloadPercent,
    useDownloadStore,
} from '/@/renderer/features/artists/store/download.store';
import { usePlayer } from '/@/renderer/features/player/context/player-context';
import { searchQueries } from '/@/renderer/features/search/api/search-api';
import {
    ListConfigMenu,
    SONG_DISPLAY_TYPES,
} from '/@/renderer/features/shared/components/list-config-menu';
import { searchLibraryItems } from '/@/renderer/features/shared/utils';
import { songsQueries } from '/@/renderer/features/songs/api/songs-api';
import { useCurrentServer, usePlayerSong, useShowExternalPlays } from '/@/renderer/store';
import { useSettingsStore } from '/@/renderer/store/settings.store';
import { ActionIcon } from '/@/shared/components/action-icon/action-icon';
import { Badge } from '/@/shared/components/badge/badge';
import { Center } from '/@/shared/components/center/center';
import { Grid } from '/@/shared/components/grid/grid';
import { Group } from '/@/shared/components/group/group';
import { Icon } from '/@/shared/components/icon/icon';
import { Progress } from '/@/shared/components/progress/progress';
import { Spinner } from '/@/shared/components/spinner/spinner';
import { Stack } from '/@/shared/components/stack/stack';
import { TextInput } from '/@/shared/components/text-input/text-input';
import { TextTitle } from '/@/shared/components/text-title/text-title';
import { Text } from '/@/shared/components/text/text';
import { useDebouncedValue } from '/@/shared/hooks/use-debounced-value';
import { LibraryItem, Song, SongListSort, SortOrder } from '/@/shared/types/domain-types';
import { ItemListKey, ListDisplayType, Play, TableColumn } from '/@/shared/types/types';
import { normalizeTitle } from '/@/shared/utils/track-title';

const TABLE_ROW_HEIGHT = {
    compact: 40,
    default: 64,
    large: 88,
} as const;

const TABLE_HEADER_HEIGHT = 40;

interface SongTableListContainerProps {
    children: React.ReactNode;
    enableHeader?: boolean;
    itemCount: number;
    maxRows?: number;
    tableSize?: 'compact' | 'default' | 'large';
}

export const SongTableListContainer = ({
    children,
    enableHeader = true,
    itemCount,
    maxRows = 5,
    tableSize = 'default',
}: SongTableListContainerProps) => {
    const rowHeight = TABLE_ROW_HEIGHT[tableSize];
    const headerOffset = enableHeader ? TABLE_HEADER_HEIGHT : 0;
    const height = headerOffset + rowHeight * Math.min(itemCount, maxRows);
    return <div style={{ height }}>{children}</div>;
};

/** A YouTube Music top song that is not in the library, shaped as a song row. */
export type ExternalSong = SongWithExternalPlays & {
    _download: { album: string; artistId: string; artistName: string; videoId: string };
};

export const isExternalSong = (item: unknown): item is ExternalSong =>
    Boolean((item as ExternalSong | undefined)?._download);

const downloadExternalSong = (song: ExternalSong, title: string) =>
    openDownloadModal(
        {
            album: song._download.album,
            artist: song._download.artistName,
            artistId: song._download.artistId,
            id: song.id,
        },
        title,
        { videoId: song._download.videoId },
    );

/**
 * The artist's popular songs on YouTube Music that are not in the library yet, most played first.
 * `artistId` is the library artist id, or `external:<name>` for an artist not in the library.
 */
export const useMissingTopSongs = (artistId: string, artistName: string) => {
    const server = useCurrentServer();
    const showPlays = useShowExternalPlays();
    const isLibraryArtist = !artistId.startsWith('external:');

    const topSongsQuery = useQuery(searchQueries.externalArtistTopSongs(artistName));
    const librarySongsQuery = useQuery({
        ...songsQueries.list({
            query: {
                artistIds: [artistId],
                limit: 500,
                sortBy: SongListSort.PLAY_COUNT,
                sortOrder: SortOrder.DESC,
                startIndex: 0,
            },
            serverId: server?.id,
        }),
        enabled: isLibraryArtist,
    });

    const songs = useMemo(() => {
        if (!topSongsQuery.data || (isLibraryArtist && !librarySongsQuery.data)) return [];

        const known = new Set(
            (librarySongsQuery.data?.items || []).map((song) => normalizeTitle(song.name)),
        );
        // Links to a stub artist would lead nowhere, so those rows get no artist.
        const artists = isLibraryArtist
            ? [
                  {
                      id: artistId,
                      imageId: null,
                      imageUrl: null,
                      name: artistName,
                      userFavorite: false,
                      userRating: null,
                  },
              ]
            : [];

        return topSongsQuery.data
            .filter((song) => !known.has(normalizeTitle(song.title)))
            .sort((a, b) => (b.plays ?? -1) - (a.plays ?? -1))
            .map(
                (song) =>
                    ({
                        _download: {
                            // A single has no album: it is filed as its own one-song album.
                            album: song.album || song.title,
                            artistId,
                            artistName,
                            videoId: song.videoId,
                        },
                        _itemType: LibraryItem.SONG,
                        _serverId: server?.id ?? '',
                        _serverType: server?.type,
                        album: song.album,
                        albumArtistName: artistName,
                        albumArtists: artists,
                        albumId: '',
                        artistName,
                        artists,
                        duration: song.duration ? song.duration * 1000 : null,
                        externalPlays: showPlays ? song.plays : undefined,
                        genres: [],
                        id: `external:youtube-music:song:${song.videoId}`,
                        imageId: null,
                        imageUrl: song.imageUrl,
                        name: song.title,
                    }) as unknown as ExternalSong,
            );
    }, [
        artistId,
        artistName,
        isLibraryArtist,
        librarySongsQuery.data,
        server?.id,
        server?.type,
        showPlays,
        topSongsQuery.data,
    ]);

    return {
        isLoading: topSongsQuery.isLoading || (isLibraryArtist && librarySongsQuery.isLoading),
        songs,
    };
};

type CellProps = Parameters<typeof ItemTableListColumn>[0];

// Columns that make sense for a song that is not in the library; the rest render empty.
const EXTERNAL_SONG_COLUMNS = new Set<TableColumn>([
    TableColumn.ALBUM,
    TableColumn.ALBUM_ARTIST,
    TableColumn.ARTIST,
    TableColumn.DURATION,
    TableColumn.EXTERNAL_PLAYS,
    TableColumn.IMAGE,
    TableColumn.ROW_INDEX,
    TableColumn.TITLE,
    TableColumn.TITLE_ARTIST,
    TableColumn.TITLE_COMBINED,
]);

const DownloadCell = ({ song, ...props }: CellProps & { song: ExternalSong }) => {
    const { t } = useTranslation();
    const progress = useDownloadStore((state) => state.downloads[song.id]?.progress);

    return (
        <TableColumnContainer {...props} type={TableColumn.ACTIONS}>
            {isDownloadActive(progress?.stage) && progress ? (
                progress.stage === 'scanning' ? (
                    <Center>
                        <Spinner size="sm" />
                    </Center>
                ) : (
                    <Progress animated value={getDownloadPercent(progress)} w="100%" />
                )
            ) : (
                <ActionIcon
                    icon="download"
                    onClick={(event) => {
                        event.stopPropagation();
                        downloadExternalSong(song, t('download.trackAction'));
                    }}
                    size="xs"
                    tooltip={{ label: t('download.trackAction') }}
                    variant="subtle"
                />
            )}
        </TableColumnContainer>
    );
};

const TopSongsCell = (props: CellProps) => {
    const type = props.columns[props.columnIndex].id as TableColumn;
    const isDataRow = !props.enableHeader || props.rowIndex > 0;
    const item = isDataRow
        ? (props.getRowItem?.(props.rowIndex) ?? props.data[props.rowIndex])
        : undefined;

    if (!isExternalSong(item)) return <ItemTableListColumn {...props} />;
    if (type === TableColumn.ACTIONS) return <DownloadCell {...props} song={item} />;
    if (!EXTERNAL_SONG_COLUMNS.has(type)) {
        return (
            <TableColumnContainer {...props} type={type}>
                {null}
            </TableColumnContainer>
        );
    }
    return <ItemTableListColumn {...props} enableDrag={false} />;
};

interface ArtistTopSongsTableProps {
    /** Library songs and songs not in the library yet, in display order. */
    songs: SongWithExternalPlays[];
    /** Extra controls shown next to the search input. */
    toolbar?: ReactNode;
}

/**
 * The top songs table of an artist page. Rows not in the library cannot be played or selected:
 * double-click or their download button downloads them instead.
 */
export const ArtistTopSongsTable = ({ songs, toolbar }: ArtistTopSongsTableProps) => {
    const { t } = useTranslation();
    const [searchTerm, setSearchTerm] = useState('');
    const [debouncedSearchTerm] = useDebouncedValue(searchTerm, 300);
    const tableConfig = useSettingsStore((state) => state.lists[ItemListKey.SONG]?.table);
    const currentSong = usePlayerSong();
    const player = usePlayer();
    const defaultControls = useDefaultItemListControls();

    const filteredSongs = useMemo(
        () => searchLibraryItems(songs, debouncedSearchTerm, LibraryItem.SONG),
        [songs, debouncedSearchTerm],
    );

    const hasExternalSongs = songs.some(isExternalSong);
    const columns = useMemo((): ItemTableListColumnConfig[] => {
        const base = tableConfig?.columns || [];
        const hasActions = base.some(
            (column) => column.id === TableColumn.ACTIONS && column.isEnabled,
        );
        if (!hasExternalSongs || hasActions) return base;
        // The download buttons live in the actions column.
        return [
            ...base.filter((column) => column.id !== TableColumn.ACTIONS),
            { align: 'center', id: TableColumn.ACTIONS, isEnabled: true, pinned: null, width: 60 },
        ];
    }, [hasExternalSongs, tableConfig?.columns]);

    const { handleColumnReordered } = useItemListColumnReorder({ itemListKey: ItemListKey.SONG });
    const { handleColumnResized } = useItemListColumnResize({ itemListKey: ItemListKey.SONG });

    const overrideControls: Partial<ItemControls> = useMemo(
        () => ({
            onClick: (args) => {
                if (!isExternalSong(args.item)) defaultControls.onClick?.(args);
            },
            onDoubleClick: ({ item, meta }) => {
                if (!item) return;
                if (isExternalSong(item)) {
                    downloadExternalSong(item, t('download.trackAction'));
                    return;
                }
                const playType = (meta?.playType as Play) || Play.NOW;
                const queue = meta?.singleSongOnly
                    ? [item as Song]
                    : filteredSongs.filter((song) => !isExternalSong(song));
                player.addToQueueByData(queue, playType, item.id);
            },
            onMore: (args) => {
                if (!isExternalSong(args.item)) defaultControls.onMore?.(args);
            },
        }),
        [defaultControls, filteredSongs, player, t],
    );

    if (!tableConfig) return null;

    return (
        <>
            <Group gap="sm" w="100%">
                <TextInput
                    flex={1}
                    leftSection={<Icon icon="search" />}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder={t('common.search')}
                    radius="xl"
                    rightSection={
                        searchTerm ? (
                            <ActionIcon
                                icon="x"
                                onClick={() => setSearchTerm('')}
                                size="sm"
                                variant="transparent"
                            />
                        ) : null
                    }
                    styles={{
                        input: {
                            background: 'transparent',
                            border: '1px solid rgba(255, 255, 255, 0.05)',
                        },
                    }}
                    value={searchTerm}
                />
                {toolbar}
                <ListConfigMenu
                    displayTypes={[
                        { hidden: true, value: ListDisplayType.GRID },
                        ...SONG_DISPLAY_TYPES,
                    ]}
                    listKey={ItemListKey.SONG}
                    optionsConfig={{
                        table: {
                            itemsPerPage: { hidden: true },
                            pagination: { hidden: true },
                        },
                    }}
                    tableColumnsData={SONG_TABLE_COLUMNS}
                />
            </Group>
            {filteredSongs.length > 0 ? (
                <SongTableListContainer
                    enableHeader={tableConfig.enableHeader}
                    itemCount={filteredSongs.length}
                    maxRows={5}
                    tableSize={tableConfig.size}
                >
                    <ItemTableList
                        activeRowId={currentSong?.id}
                        autoFitColumns={tableConfig.autoFitColumns}
                        CellComponent={TopSongsCell}
                        columns={columns}
                        data={filteredSongs}
                        enableAlternateRowColors={tableConfig.enableAlternateRowColors}
                        enableDrag
                        enableDragScroll={false}
                        enableExpansion={false}
                        enableHeader={tableConfig.enableHeader}
                        enableHorizontalBorders={tableConfig.enableHorizontalBorders}
                        enableRowHoverHighlight={tableConfig.enableRowHoverHighlight}
                        enableSelection
                        enableSelectionDialog={false}
                        enableVerticalBorders={tableConfig.enableVerticalBorders}
                        itemType={LibraryItem.SONG}
                        onColumnReordered={handleColumnReordered}
                        onColumnResized={handleColumnResized}
                        overrideControls={overrideControls}
                        size={tableConfig.size}
                    />
                </SongTableListContainer>
            ) : (
                <Center py="xl" w="100%">
                    <Text fw={500} isMuted isNoSelect size="sm">
                        {t('common.noResultsFromQuery')}
                    </Text>
                </Center>
            )}
        </>
    );
};

/** Top songs section of the page of an artist that is not in the library. */
export const ExternalArtistTopSongs = ({
    artistName,
    order,
}: {
    artistName: string;
    order?: number;
}) => {
    const { t } = useTranslation();
    const { isLoading, songs } = useMissingTopSongs(`external:${artistName}`, artistName);

    if (!isElectron() || (!isLoading && songs.length === 0)) return null;

    return (
        <Grid.Col order={order} span={12}>
            <section>
                <Stack gap="md">
                    <div className={styles.albumSectionTitle}>
                        <Group>
                            <TextTitle fw={700} order={3}>
                                {t('page.albumArtistDetail.topSongs')}
                            </TextTitle>
                            {!isLoading && <Badge>{songs.length}</Badge>}
                        </Group>
                        <div className={styles.albumSectionDividerContainer}>
                            <div className={styles.albumSectionDivider} />
                        </div>
                    </div>
                    {isLoading ? (
                        <Group justify="center" py="md">
                            <Spinner container />
                        </Group>
                    ) : (
                        <ArtistTopSongsTable songs={songs} />
                    )}
                </Stack>
            </section>
        </Grid.Col>
    );
};
