import { ClerkProvider } from '@clerk/nextjs';
import type { Metadata } from 'next';

import { requireRoutablePage } from '@/lib/requireSignedIn';
import { getDictionary } from '@/i18n/getDictionary';

import { SourcesRouteContent } from './SourcesRouteContent';

/** The tab's title and the shared link's description, in the request's locale. */
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
    const { locale } = await params;
    const { title, description } = getDictionary(locale).pageMetadata.dataSources;

    // Not for search engines until the search work ships (003A-FR-017).
    return { title, description, robots: { index: false } };
}

// The cook's frame reads the live session, so the route is per request.
export const dynamic = 'force-dynamic';

/**
 * Anybody may open this page. It returns the same tree for every reader, and the browser's session chooses the frame:
 * the nested `dynamic` provider hands the server's session to the hooks below it as their first state.
 */
export default async function DataSourcesRoute({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    requireRoutablePage(locale, `/${locale}/legal/sources`);

    return (
        <ClerkProvider dynamic>
            <SourcesRouteContent />
        </ClerkProvider>
    );
}
