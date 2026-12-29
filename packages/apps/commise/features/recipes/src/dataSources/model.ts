/**
 * @module @commise/features-recipes/dataSources/model — the Data sources page's props and its one pure card model
 * (plan R55, design §S16).
 *
 * Both platforms render a source from {@link dataSourceCardModel}, so the heading rule, the links' names and the
 * address gate cannot hold on one platform and not the other. The source itself is the food service's wire type,
 * taken from its client package and never redeclared (ADR-0014).
 *
 * ⛔ No id is ever mapped to a word here. Every name, licence title and credit arrives on the wire (§S16); a second
 * map in the client would be a second register, kept by hand.
 */
import type { DataSourceView } from '@kitchensink/food-service-client';
import { safeHttpUrl } from '@kitchensink/recipe-core/external-url';
import type { ReactNode } from 'react';

import { fillTemplate } from '@commise/i18n';
import type { DataSourcesMessages } from './messages.js';

/** A link the page may render: a verified http(s) href and its accessible name. */
export interface DataSourceLink {
    readonly href: string;
    readonly accessibleName: string;
}

/** What one card shows, beyond the source's own fields. */
export interface DataSourceCardModel {
    /** The short name, or the name when the source has none. */
    readonly heading: string;
    /** The full name, shown under a short-name heading; absent when the name is already the heading. */
    readonly fullName: string | undefined;
    /** The licence link, or `null` when its address is not http(s); then the licence title shows as text. */
    readonly licence: DataSourceLink | null;
    /** The website link, or `null` when its address is not http(s); then the card shows no website link. */
    readonly homepage: DataSourceLink | null;
}

/**
 * A link to an address, or `null` when the address is not an absolute http(s) URL. The wire already carries the
 * register's https addresses; this gate is what stands between a malformed one and `Linking.openURL`. Pure.
 *
 * @param address - The address the source gives.
 * @param accessibleName - The link's accessible name.
 * @returns The link, or `null`.
 */
function linkTo(address: string, accessibleName: string): DataSourceLink | null {
    const safe = safeHttpUrl(address);

    return safe === null ? null : { href: safe.href, accessibleName };
}

/**
 * What one source's card shows. Pure.
 *
 * @param source - One source, as the food service sends it.
 * @param messages - The page's localized copy.
 * @returns The card's heading, its full-name line, and its two links.
 */
export function dataSourceCardModel(source: DataSourceView, messages: DataSourcesMessages): DataSourceCardModel {
    const heading = source.shortName ?? source.name;

    return {
        heading,
        fullName: source.shortName === undefined ? undefined : source.name,
        licence: linkTo(
            source.licenceUrl,
            fillTemplate(messages.licenceLinkName, { licence: source.licenceName, source: heading }),
        ),
        homepage: linkTo(source.homepage, fillTemplate(messages.homepageLinkName, { source: heading })),
    };
}

/** The card's content width, in units of text, from which a term stands beside its value. */
const BESIDE_FROM = 320;
/** The width from which it stands beside its value with more room. */
const ROOMY_FROM = 576;

/** How a source card sets a term and its value. */
export type SourceCardLayout = 'stacked' | 'beside' | 'roomy';

/**
 * How the card sets a term and its value: the web card states the same two limits as container rules. Pure.
 *
 * @param contentWidth - The width the card has for its content.
 * @param cappedScale - The text scale the card is drawn at.
 * @returns The layout.
 */
export function sourceCardLayoutOf(contentWidth: number, cappedScale: number): SourceCardLayout {
    const width = contentWidth / cappedScale;

    if (width < BESIDE_FROM) {
        return 'stacked';
    }

    return width < ROOMY_FROM ? 'beside' : 'roomy';
}

/** A date inside a text, alone between characters that are not digits: `YYYY-MM-DD`, `YYYY-YYYY` or `YYYY-MM`. */
const DATE = /(?<!\d)(\d{4}-\d{2}-\d{2}|\d{4}-\d{4}|\d{4}-\d{2})(?!\d)/;

/**
 * A text cut at its dates, so a browser can be told to keep each date on one line. No character is added or changed:
 * the joined pieces are the text. Pure.
 *
 * @param text - The text to cut.
 * @returns The pieces in order, each with where it starts in the text.
 */
export function piecesAroundDates(
    text: string,
): readonly { readonly at: number; readonly text: string; readonly isDate: boolean }[] {
    let at = 0;

    // `split` with a capturing group puts each date at an odd index.
    return text.split(DATE).flatMap((piece, index) => {
        const start = at;
        at += piece.length;

        return piece === '' ? [] : [{ at: start, text: piece, isDate: index % 2 === 1 }];
    });
}

/** Props for `DataSourceCard`: one source. */
export interface DataSourceCardProps {
    /** One source a stored value cites, as the food service sends it. */
    readonly source: DataSourceView;
}

/** Props for the native `DataSourceCard`: the source, and the adapter that opens a verified link. */
export interface DataSourceCardNativeProps extends DataSourceCardProps {
    /** Opens a verified http(s) href in the system browser. Defaults to `openExternalUrl`. */
    readonly onOpen?: (href: string) => void;
}

/** Props for `DataSourcesList`: the sources a stored value cites, in the order the service sent them. */
export interface DataSourcesListProps {
    /** The cited sources, in the service's order; the list never sorts them again. */
    readonly sources: readonly DataSourceView[];
}

/** Props for the native `DataSourcesList`. */
export interface DataSourcesListNativeProps extends DataSourcesListProps {
    /** Passed to each card; see {@link DataSourceCardNativeProps.onOpen}. */
    readonly onOpen?: (href: string) => void;
}

/** Props for `DataSourcesLoadError`. */
export interface DataSourcesLoadErrorProps {
    /** Retries the read. The read's boundary owns what retrying means. */
    readonly onRetry: () => void;
    /** Whether that retry is in flight: Try again stays where it is, busy (§S16 "States"). */
    readonly retrying: boolean;
    /**
     * Failed reads so far (TanStack's `errorUpdateCount`). Each one is announced: the web alert is a new node for each,
     * because a live region is silent when its words do not change.
     */
    readonly failures: number;
}

/**
 * Props for the native `DataSourcesLoadError`: Try again only. The failure's words are the screen's always-mounted
 * live region, which Android speaks only at a change of a region it already holds (`LiveRegion`'s own rule).
 */
export type DataSourcesLoadErrorNativeProps = Omit<DataSourcesLoadErrorProps, 'failures'>;

/** The way back from the page, to Profile (`buildSpec.md` §9.2). The host owns the route and the router. */
export interface DataSourcesBack {
    /** The accessible name: "Back to Profile". */
    readonly label: string;
    /** The parent's name, for the 840+ eyebrow: "‹ Profile". */
    readonly parent: string;
    /** The parent's web address, so a modified click (a new tab) still works. */
    readonly href?: string;
    /** Go back: a plain click comes here and the link's own navigation is cancelled. */
    readonly onPress: () => void;
}

/** Props for the web `DataSourcesScreen`. */
export interface DataSourcesScreenProps {
    /** The way back, when the page was reached from somewhere that has a name (Profile). */
    readonly back?: DataSourcesBack;
}

/** Props for the web `DataSourcesPage`: the region below the intro, where the read's states render. */
export interface DataSourcesPageProps {
    /** The read's state — the skeleton, the error, or the list — which the host's boundary chooses. */
    readonly children: ReactNode;
    /**
     * Advances when a retry takes the failure, and its Try again, off the page: the heading then takes focus (web) or
     * the reading cursor (native), so neither is lost with the control (WCAG 2.2 SC 2.4.3).
     */
    readonly headingFocusSignal: number;
}

/** Props for the web `DataSourcesPage`: the shared props and the way back. */
export interface DataSourcesPageWebProps extends DataSourcesPageProps, DataSourcesScreenProps {}

/** Props for the native `DataSourcesPage`, a full-screen sheet (the recipe detail's, which has no stack to push onto). */
export interface DataSourcesPageNativeProps extends DataSourcesPageProps {
    /** The sheet's one way out: Close, and Android back (§S16). */
    readonly onRequestClose: () => void;
}

/**
 * Props for the native `DataSourcesPushedPage`: the page a stack pushes (A-026), with the web page's way back. `href`
 * is web's and native ignores it.
 */
export interface DataSourcesPushedPageProps extends DataSourcesPageProps {
    /** The way back, to the screen that pushed it ("Back to Profile"). */
    readonly back: DataSourcesBack;
}

/** Props of the native pushed Data sources screen (the page on its read): the host owns the route and the way back. */
export interface DataSourcesPushedScreenProps {
    /** The way back, to the screen that pushed it ("Back to Profile"). The host names it and owns the navigator. */
    readonly back: DataSourcesBack;
}

/** Props of the native Data sources screen (the sheet on its read). */
export interface DataSourcesScreenNativeProps {
    /** Close, Android back: the sheet's one way out. */
    readonly onRequestClose: () => void;
}
