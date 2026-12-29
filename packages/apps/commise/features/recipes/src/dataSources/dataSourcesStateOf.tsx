/**
 * @module dataSources/dataSourcesStateOf — the Data sources read's states, web (curated U25;
 * `docs/design/ingredientSpecialization.md` §S16). The cook's page and the public page both nest what this returns, so
 * what a reader is told about the read cannot differ between them. It is a function and not a component: each page
 * holds the read's one state (`useDataSourcesView`), and no component takes a prop that chooses its subtree.
 *
 * @pattern Visitor — an exhaustive switch over the read's state, a discriminated union (`dataSourcesViewOf`)
 */
import type { ReactElement } from 'react';

import { DataSourcesList } from './DataSourcesList.js';
import { DataSourcesLoadError } from './DataSourcesLoadError.js';
import { DataSourcesOffline } from './DataSourcesOffline.js';
import { DataSourcesSkeleton } from './DataSourcesSkeleton.js';
import type { DataSourcesViewModel } from './useDataSourcesView.js';

/**
 * The elements under a frame's intro. Pure.
 *
 * @param read - The page's state, its failure count and Try again.
 * @returns The state's leaf.
 */
export function dataSourcesStateOf({
    view,
    failures,
    onRetry,
}: Omit<DataSourcesViewModel, 'recoveries'>): ReactElement {
    switch (view.kind) {
        case 'loading':
            return <DataSourcesSkeleton />;
        case 'offline':
            return <DataSourcesOffline />;
        case 'error':
            return <DataSourcesLoadError onRetry={onRetry} retrying={view.retrying} failures={failures} />;
        case 'loaded':
            return <DataSourcesList sources={view.sources} />;

        default: {
            const unhandled: never = view;

            return unhandled;
        }
    }
}
