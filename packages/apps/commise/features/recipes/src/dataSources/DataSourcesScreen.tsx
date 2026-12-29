'use client';

/**
 * @module dataSources/DataSourcesScreen — the Data sources page on its read, web (curated U25;
 * `docs/design/ingredientSpecialization.md` §S16).
 *
 * The orchestration component: it reads `GET /api/v1/foods/sources` straight from food-service (plan 002 S5) through
 * `useDataSourcesView`, and nests the elements `dataSourcesStateOf` returns. The heading and the intro show at once,
 * whatever the read is doing.
 *
 * @pattern Headless hook — this frame holds the read's one state; `dataSourcesStateOf` draws it
 */
import type { FC } from 'react';

import { DataSourcesPage } from './DataSourcesPage.js';
import { dataSourcesStateOf } from './dataSourcesStateOf.js';
import type { DataSourcesScreenProps } from './model.js';
import { useDataSourcesView } from './useDataSourcesView.js';

/**
 * @componentKind orchestration
 */
export const DataSourcesScreen: FC<DataSourcesScreenProps> = ({ back }) => {
    const { view, failures, recoveries, onRetry } = useDataSourcesView();

    return (
        <DataSourcesPage headingFocusSignal={recoveries} {...(back === undefined ? {} : { back })}>
            {dataSourcesStateOf({ view, failures, onRetry })}
        </DataSourcesPage>
    );
};
