import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';

import { appDocument } from '@/app/appDocument';
import { CanonicalLink } from '@/components/app/CanonicalLink';
import { SIDEBAR_COOKIE, sidebarCollapsedFrom } from '@/components/home/chrome/sidebarPreference';
import { getDictionary } from '@/i18n/getDictionary';
import { DEFAULT_ROUTE_LOCALE, isRoutableLocale } from '@/lib/i18n';

/**
 * The prerender set, should this route ever become static: the default route locale only. Today the layout reads
 * `cookies()`, so every page renders per request. The other ~250 regions would render on demand, because prerendering
 * them all builds every page 250 times for a difference in dates and numbers alone.
 */
export function generateStaticParams(): { locale: string }[] {
    return [{ locale: DEFAULT_ROUTE_LOCALE }];
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
    const { locale } = await params;
    const { home } = getDictionary(locale);

    return { title: home.title, description: home.tagline };
}

/**
 * Root layout for the localized app. Every route lives under `/[locale]`, so this segment IS the root layout — the
 * standard Next.js App Router i18n shape. It rejects an unsupported locale and renders the app's document,
 * {@link appDocument}, which also frames the global 404 page (`global-not-found.tsx`); the provider chain, the Clerk URL
 * props and the analytics mount are documented there. It reads one cookie, the sidebar's collapse preference.
 */
export default async function LocaleLayout({
    children,
    params,
}: {
    children: React.ReactNode;
    params: Promise<{ locale: string }>;
}) {
    const { locale } = await params;

    if (!isRoutableLocale(locale)) {
        notFound();
    }

    // The sidebar's width is read here, on the server, so the first paint has it: no hydration mismatch, no shift.
    const sidebarCollapsed = sidebarCollapsedFrom((await cookies()).get(SIDEBAR_COOKIE)?.value);

    return appDocument({
        locale,
        children: (
            <>
                <CanonicalLink />
                {children}
            </>
        ),
        sidebarCollapsed,
    });
}
