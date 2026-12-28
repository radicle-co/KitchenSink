'use client';

/**
 * @module dataSources/DataSourcesScreen — the Data sources page on its read, web (curated U25;
 * `docs/design/ingredientSpecialization.md` §S16).
 *
 * The orchestration component: it reads `GET /api/v1/foods/sources` straight from food-service (plan 002 S5) through
 * `useDataSourcesView`, and nests `DataSourcesStates`. The heading and the intro show at once, whatever the read is
 * doing.
 *
 * @pattern Headless hook — the frame takes only `recoveries` from the read; `DataSourcesStates` draws its states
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
    const { recoveries } = useDataSourcesView();

    return (
        <DataSourcesPage headingFocusSignal={recoveries} {...(back === undefined ? {} : { back })}>
            <DataSourcesStates />
        </DataSourcesPage>
    );
};
