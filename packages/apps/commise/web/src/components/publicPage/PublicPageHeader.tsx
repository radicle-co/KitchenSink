'use client';

/**
 * @module publicPage/PublicPageHeader — the header of a web page that anybody may read (003A-DATASOURCES2): the logo
 * with the name, "Sign in" and "Create account". It imports nothing from the sign-in library, because a public recipe
 * page uses it and must not load that library.
 */
import { useMessages, useRouteLocale } from '@commise/i18n/react';
import type { Route } from 'next';
import Link from 'next/link';
import type { FC } from 'react';

import { webMessages } from '@/i18n/messages';
import { signInPathFor, signUpPathFor } from '@/lib/signInReturn';

/** Props for {@link PublicPageHeader}. */
export interface PublicPageHeaderProps {
    /** The page's own path, where signing in or signing up brings the reader back to. */
    readonly returnPath: string;
}

/**
 * @param props - The page to come back to.
 * @returns The header.
 * @componentKind render
 */
export const PublicPageHeader: FC<PublicPageHeaderProps> = ({ returnPath }) => {
    const { publicPage, home } = useMessages(webMessages);
    const locale = useRouteLocale();

    return (
        <header>
            <Link href={`/${locale}` as Route}>{home.title}</Link>
            <div>
                <Link href={signInPathFor(locale, returnPath) as Route}>{publicPage.signIn}</Link>
                <Link href={signUpPathFor(locale, returnPath) as Route}>{publicPage.createAccount}</Link>
            </div>
        </header>
    );
};
