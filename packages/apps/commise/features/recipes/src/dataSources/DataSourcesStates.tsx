'use client';

/**
 * @module dataSources/DataSourcesStates — the Data sources read's states, web (curated U25;
 * `docs/design/ingredientSpecialization.md` §S16): the one leaf the read's state picks. The cook's page and the public
 * page both nest it, so what a reader is told about the read cannot differ between them.
 *
 * @pattern Headless hook — `useDataSourcesView` reads; this component draws, from no props
 * @pattern State — the read's state, a discriminated union (`dataSourcesViewOf`), selects the one leaf that draws it
 */
import { offlineNoticeMessages } from '@commise/features-core/offline';
import { useMessages } from '@commise/i18n/react';
import { OfflineReadSlot } from '@commise/ui/offline-notice';
import type { FC } from 'react';

import { DataSourcesList } from './DataSourcesList.js';
import { DataSourcesLoadError } from './DataSourcesLoadError.js';
import { DataSourcesSkeleton } from './DataSourcesSkeleton.js';
import { useDataSourcesView } from './useDataSourcesView.js';

/**
 * The read's states under a frame's intro.
 *
 * @returns The state's leaf.
 * @sideEffect Reads the data sources.
 * @componentKind orchestration
 */
export const DataSourcesStates: FC = () => {
    const { view, failures, onRetry } = useDataSourcesView();
    const { readOffline } = useMessages(offlineNoticeMessages);

    return (
        <>
            {view.kind === 'loading' && <DataSourcesSkeleton />}
            {view.kind === 'offline' && <OfflineReadSlot message={readOffline} />}
            {view.kind === 'error' && (
                <DataSourcesLoadError onRetry={onRetry} retrying={view.retrying} failures={failures} />
            )}
            {view.kind === 'loaded' && <DataSourcesList sources={view.sources} />}
        </>
    );
};
