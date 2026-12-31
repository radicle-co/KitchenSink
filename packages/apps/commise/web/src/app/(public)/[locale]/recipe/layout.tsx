import { notFound } from 'next/navigation';
import type { ReactElement, ReactNode } from 'react';

import { isRoutableLocale } from '@/lib/i18n';

/** Trial root layout for the public address: no Clerk, no cookies, no providers. */
export default async function PublicRecipeLayout({
    children,
    params,
}: {
    children: ReactNode;
    params: Promise<{ locale: string }>;
}): Promise<ReactElement> {
    const { locale } = await params;

    if (!isRoutableLocale(locale)) {
        notFound();
    }

    return (
        <html lang={locale}>
            <body>{children}</body>
        </html>
    );
}
