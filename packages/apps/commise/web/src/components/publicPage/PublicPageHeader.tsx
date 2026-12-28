'use client';

/**
 * @module publicPage/PublicPageHeader — the header of a web page that anybody may read (003A-DATASOURCES2): the logo
 * with the name, "Sign in" and "Create account". It imports nothing from the sign-in library.
 */
import { authSurfaceMessages } from '@commise/features-account';
import { useMessages, useRouteLocale } from '@commise/i18n/react';
import type { Route } from 'next';
import Link from 'next/link';
import { useRef, type FC } from 'react';

import { webMessages } from '@/i18n/messages';
import { signInPathFor, signUpPathFor } from '@/lib/signInReturn';

import { usePageScrolled } from './usePageScrolled';
import { useSharesOneRow } from './useSharesOneRow';

/** Props for {@link PublicPageHeader}. */
export interface PublicPageHeaderProps {
    /** The page's own path, where signing in or signing up brings the reader back to. */
    readonly returnPath: string;
}

/**
 * Three siblings, so that the fade can stand between the page and the floating capsule: a sentinel at the top of the
 * page, the fade, and the capsule. The page's box is their direct parent. The look is in `globals.css`, keyed on the
 * data attributes. It holds refs because only the browser knows whether the page has moved and whether the row has
 * wrapped.
 *
 * @pattern Observer — two hooks watch the sentinel and the row
 *
 * @param props - The page to come back to.
 * @returns The header.
 * @componentKind render
 */
export const PublicPageHeader: FC<PublicPageHeaderProps> = ({ returnPath }) => {
    const { home } = useMessages(webMessages);
    const { signInAction, createAccountAction } = useMessages(authSurfaceMessages);
    const locale = useRouteLocale();
    const sentinelRef = useRef<HTMLDivElement>(null);
    const capsuleRef = useRef<HTMLElement>(null);
    const logoRef = useRef<HTMLAnchorElement>(null);
    const linksRef = useRef<HTMLDivElement>(null);
    const scrolled = usePageScrolled(sentinelRef);
    const oneRow = useSharesOneRow(capsuleRef, logoRef, linksRef);

    return (
        <>
            <div ref={sentinelRef} aria-hidden="true" data-public-sentinel="" />
            <div aria-hidden="true" data-public-fade="" data-one-row={oneRow} data-scrolled={scrolled} />
            <header ref={capsuleRef} data-public-capsule="" data-one-row={oneRow}>
                <Link ref={logoRef} href={`/${locale}` as Route} data-public-home="">
                    <span aria-hidden="true" data-public-logo-mark="" />
                    <span data-public-press="">{home.title}</span>
                </Link>
                <div ref={linksRef} data-public-links="">
                    <Link href={signInPathFor(locale, returnPath) as Route}>
                        <span data-public-press="">{signInAction}</span>
                    </Link>
                    <Link href={signUpPathFor(locale, returnPath) as Route}>
                        <span data-public-press="">{createAccountAction}</span>
                    </Link>
                </div>
            </header>
        </>
    );
};
