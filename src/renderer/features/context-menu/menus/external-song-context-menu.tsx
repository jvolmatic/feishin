import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import {
    downloadExternalSong,
    isExternalSong,
} from '/@/renderer/features/artists/utils/external-songs';
import { GoToAction } from '/@/renderer/features/context-menu/actions/go-to-action';
import { MoveQueueItemsAction } from '/@/renderer/features/context-menu/actions/move-queue-items-action';
import { PlayAction } from '/@/renderer/features/context-menu/actions/play-action';
import { RemoveFromQueueAction } from '/@/renderer/features/context-menu/actions/remove-from-queue-action';
import { ContextMenuPreview } from '/@/renderer/features/context-menu/components/context-menu-preview';
import { ContextMenu } from '/@/shared/components/context-menu/context-menu';
import { LibraryItem, QueueSong, Song } from '/@/shared/types/domain-types';

interface ExternalSongContextMenuProps {
    /** Set when the menu is opened from the play queue. */
    queueItems?: QueueSong[];
    songs: Song[];
}

/**
 * The menu of a selection holding songs only on YouTube Music: they are not on the server, so
 * only playback, queue and download-to-library actions apply.
 */
export const ExternalSongContextMenu = ({ queueItems, songs }: ExternalSongContextMenuProps) => {
    const { t } = useTranslation();
    const ids = useMemo(() => songs.map((song) => song.id), [songs]);
    const downloadable = songs.length === 1 && isExternalSong(songs[0]) ? songs[0] : null;

    return (
        <ContextMenu.Content
            bottomStickyContent={<ContextMenuPreview items={songs} itemType={LibraryItem.SONG} />}
        >
            {queueItems && (
                <>
                    <RemoveFromQueueAction items={queueItems} />
                    <ContextMenu.Divider />
                </>
            )}
            <PlayAction ids={ids} itemType={LibraryItem.SONG} songs={songs} />
            {queueItems && <MoveQueueItemsAction items={queueItems} />}
            <ContextMenu.Divider />
            <ContextMenu.Item
                disabled={!downloadable}
                leftIcon="download"
                onSelect={() =>
                    downloadable && downloadExternalSong(downloadable, t('download.trackAction'))
                }
            >
                {t('download.trackAction')}
            </ContextMenu.Item>
            <ContextMenu.Divider />
            <GoToAction items={songs} />
        </ContextMenu.Content>
    );
};
