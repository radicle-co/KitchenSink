'use client';

/**
 * The `/legal/sources` page for a person without an account (003A-DATASOURCES2): the public header, then the title, the
 * two sentences and the read's state. No app shell, because the shell reads the cook's profile.
 *
 * @pattern Headless hook — this frame holds the read's one state, which places the sea; `dataSourcesStateOf` draws its states
 */
import { dataSourcesStateOf, useDataSourcesView } from '@commise/features-recipes';
import { useRouteLocale } from '@commise/i18n/react';
import type { FC } from 'react';

import { dataSourcesHref } from '@/components/app/dataSourcesHref';
import { PublicPageHeader } from '@/components/publicPage/PublicPageHeader';
import { PublicSeaAtFoot } from '@/components/publicPage/PublicSeaAtFoot';
import { PublicSeaBehindList } from '@/components/publicPage/PublicSeaBehindList';

import { PublicDataSourcesPage } from './PublicDataSourcesPage';

/**
 * The public Data sources page on its read, with the header and the sea.
 *
 * @componentKind orchestration
 */
export const PublicSourcesContent: FC = () => {
    const { view, failures, recoveries, onRetry } = useDataSourcesView();
    const locale = useRouteLocale();

    // With a list the sea stands behind its first card; with none it ends the page, below the words.
    return (
        <div data-public-page="">
            <PublicPageHeader returnPath={dataSourcesHref(locale)} />
            <PublicDataSourcesPage headingFocusSignal={recoveries}>
                <div data-public-list="">
                    {view.kind === 'loaded' && <PublicSeaBehindList />}
                    {dataSourcesStateOf({ view, failures, onRetry })}
                </div>
            </PublicDataSourcesPage>
            {view.kind !== 'loaded' && <PublicSeaAtFoot />}
        </div>
    );
};
