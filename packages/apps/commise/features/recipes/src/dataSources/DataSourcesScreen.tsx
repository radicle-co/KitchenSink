'use client';

/**
 * @module dataSources/DataSourcesScreen — the Data sources page on its read, web (curated U25;
 * `docs/design/ingredientSpecialization.md` §S16).
 *
 * The orchestration component: it reads `GET /api/v1/foods/sources` straight from food-service (plan 002 S5) through
 * `useDataSourcesView`, and nests `DataSourcesStates` for it. The heading and the intro show at once, whatever the
 * read is doing.
 */
import type { FC } from 'react';

import { DataSourcesPage } from './DataSourcesPage.js';
import { DataSourcesStates } from './DataSourcesStates.js';
import type { DataSourcesScreenProps } from './model.js';
import { useDataSourcesView } from './useDataSourcesView.js';

/**
 * @componentKind orchestration
 */
export const DataSourcesScreen: FC<DataSourcesScreenProps> = ({ back }) => {
    const { view, failures, recoveries, onRetry } = useDataSourcesView();

    return (
        <DataSourcesPage headingFocusSignal={recoveries} {...(back === undefined ? {} : { back })}>
            <DataSourcesStates view={view} failures={failures} onRetry={onRetry} />
        </DataSourcesPage>
    );
};
