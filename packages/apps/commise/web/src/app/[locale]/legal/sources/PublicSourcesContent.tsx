'use client';

/**
 * The `/legal/sources` page for a person without an account (003A-DATASOURCES2): the public header, then the title, the
 * two sentences and the read's state. No app shell, because the shell reads the cook's profile.
 *
 * @pattern State — the read's state picks the leaf, inside `DataSourcesStates`
 */
import { DataSourcesStates, useDataSourcesView } from '@commise/features-recipes';
import { useRouteLocale } from '@commise/i18n/react';
import type { FC } from 'react';

import { PublicPageHeader } from '@/components/publicPage/PublicPageHeader';

import { PublicDataSourcesPage } from './PublicDataSourcesPage';

/**
 * @componentKind orchestration
 */
export const PublicSourcesContent: FC = () => {
    const { view, failures, recoveries, onRetry } = useDataSourcesView();
    const locale = useRouteLocale();

    return (
        <>
            <PublicPageHeader returnPath={`/${locale}/legal/sources`} />
            <PublicDataSourcesPage headingFocusSignal={recoveries}>
                <DataSourcesStates view={view} failures={failures} onRetry={onRetry} />
            </PublicDataSourcesPage>
        </>
    );
};
