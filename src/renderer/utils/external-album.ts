import { useCallback, useEffect, useRef } from 'react';
import { generatePath, useLocation } from 'react-router';

import { ItemListStateItem } from '/@/renderer/components/item-list/helpers/item-list-state';
import { AppRoute } from '/@/renderer/router/routes';
import { useSetGlobalExpanded } from '/@/renderer/store/app.store';
import { useExternalAlbumFilterSettings, useSettingsStore } from '/@/renderer/store/settings.store';
import { Album, LibraryItem } from '/@/shared/types/domain-types';
import {
    isNonAlbumTitle,
    isSingleOrEpTitle,
    normalizeAlbumTitle,
} from '/@/shared/utils/album-title';

// Mirrors the ids built by the external album providers in the main process.
export const isExternalAlbum = ({ id }: { id: string }) => id.startsWith('external:');

// Stub artists built from external search results use ids of the form `external:<name>`.
export const getAlbumArtistPath = (id: string) =>
    id.startsWith('external:')
        ? generatePath(AppRoute.LIBRARY_EXTERNAL_ARTISTS_DETAIL, {
              artistName: id.slice('external:'.length),
          })
        : generatePath(AppRoute.LIBRARY_ALBUM_ARTISTS_DETAIL, { albumArtistId: id });

const getHiddenKey = (album: Album) =>
    `${album.albumArtistName.toLowerCase()}:${normalizeAlbumTitle(album.name)}`;

export const hideExternalAlbum = (album: Album) => {
    const { actions, general } = useSettingsStore.getState();
    actions.setSettings({
        general: {
            ...general,
            hiddenExternalAlbums: [...general.hiddenExternalAlbums, getHiddenKey(album)],
        },
    });
};

// Returns a filter for external album results that applies the user's single/EP, live/remix
// and hidden-album settings.
export const useExternalAlbumFilter = () => {
    const { hidden, showNonAlbums, showSingles } = useExternalAlbumFilterSettings();

    return useCallback(
        (album: Album) => {
            const isSingle = isSingleOrEpTitle(album.name) || album.songCount === 1;
            if (isSingle && !showSingles) return false;
            if (isNonAlbumTitle(album.name) && !showNonAlbums) return false;
            return !hidden.includes(getHiddenKey(album));
        },
        [hidden, showNonAlbums, showSingles],
    );
};

/**
 * Opens the album named in the location state (`expandAlbum`) once it is among `albums`: the
 * player links an album only on YouTube Music to its artist's page this way.
 */
export const useExpandAlbumFromState = (albums: Album[]) => {
    const location = useLocation();
    const setGlobalExpanded = useSetGlobalExpanded();
    const target: string | undefined = location.state?.expandAlbum;
    // Opened once per navigation, so closing it is not undone when the list refreshes.
    const openedFor = useRef<string>(undefined);

    useEffect(() => {
        if (!target || openedFor.current === location.key) return;
        const album = albums.find(
            (item) => normalizeAlbumTitle(item.name) === normalizeAlbumTitle(target),
        );
        if (!album) return;
        openedFor.current = location.key;
        setGlobalExpanded({
            item: album as unknown as ItemListStateItem,
            itemType: LibraryItem.ALBUM,
        });
    }, [albums, location.key, setGlobalExpanded, target]);
};
