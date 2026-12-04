import { useQuery } from '@tanstack/react-query';
import isElectron from 'is-electron';
import { ReactNode, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import styles from './album-artist-detail-content.module.css';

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
import { isDownloadActive } from '/@/renderer/features/artists/hooks/use-external-album-download';
import {
    getDownloadPercent,
    useDownloadStore,
} from '/@/renderer/features/artists/store/download.store';
import {
    buildExternalSong,
    downloadExternalSong,
    ExternalSong,
    externalSongDownloadId,
    isExternalSong,
} from '/@/renderer/features/artists/utils/external-songs';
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

        return topSongsQuery.data
            .filter((song) => !known.has(normalizeTitle(song.title)))
            .sort((a, b) => (b.plays ?? -1) - (a.plays ?? -1))
            .map((song) =>
                buildExternalSong({
                    ...song,
                    artistId,
                    artistName,
                    plays: showPlays ? song.plays : undefined,
                }),
            );
    }, [
        artistId,
        artistName,
        isLibraryArtist,
        librarySongsQuery.data,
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
    const progress = useDownloadStore(
        (state) => state.downloads[externalSongDownloadId(song)]?.progress,
    );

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
    /**
     * Fills its container with every row and no filter bar of its own, for a page that is the
     * list itself (search results). Otherwise it shows at most 5 rows under a filter bar.
     */
    fill?: boolean;
    /** Library songs and songs not in the library yet, in display order. */
    songs: SongWithExternalPlays[];
    /** Extra controls shown next to the search input. */
    toolbar?: ReactNode;
}

/**
 * A table of library songs mixed with songs not in the library yet (artist top songs, search
 * results). Rows not in the library play like the others (from the local preview cache) and get
 * a download button.
 */
export const ArtistTopSongsTable = ({ fill, songs, toolbar }: ArtistTopSongsTableProps) => {
    const { t } = useTranslation();
    const [searchTerm, setSearchTerm] = useState('');
    const [debouncedSearchTerm] = useDebouncedValue(searchTerm, 300);
    const tableConfig = useSettingsStore((state) => state.lists[ItemListKey.SONG]?.table);
    const currentSong = usePlayerSong();
    const player = usePlayer();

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
            onDoubleClick: ({ item, meta }) => {
                if (!item) return;
                const playType = (meta?.playType as Play) || Play.NOW;
                const queue = meta?.singleSongOnly ? [item as Song] : filteredSongs;
                player.addToQueueByData(queue, playType, item.id);
            },
        }),
        [filteredSongs, player],
    );

    if (!tableConfig) return null;

    const table = (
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
    );
    const noResults = (
        <Center py="xl" w="100%">
            <Text fw={500} isMuted isNoSelect size="sm">
                {t('common.noResultsFromQuery')}
            </Text>
        </Center>
    );

    if (fill) return filteredSongs.length > 0 ? table : noResults;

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
                    {table}
                </SongTableListContainer>
            ) : (
                noResults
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
