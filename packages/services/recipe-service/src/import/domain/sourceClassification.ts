/**
 * What the facts of an imported recipe's page allow: whether it is open, third-party or paid, and whether a paid page may go
 * public (ADR-0093 sections 3 and 5, spec 003B FR-010 to FR-017).
 *
 * @pattern Specification
 */
import { PAID_CONTENT_HOLD_MONTHS } from '@kitchensink/recipe-core';
import { z } from 'zod';

import type {
    SOURCE_RECORD_CLASSES,
    SOURCE_RECORD_CLASSIFICATIONS,
} from '../../database/schema/recipeSourceRecords.js';

/**
 * The facts of one source. Each has three answers: a value (stated), `null` (the page was read and does not state it) and a
 * missing key (not read). Neither of the last two ever opens a source or accuses it.
 */
export interface SourceFacts {
    /** The cook holds a live, confirmed claim for the page's site. */
    readonly ownSiteClaim?: boolean | null;
    /** The licence address that the recipe's own structured data states. */
    readonly licence?: string | null;
    /** A curator recorded the work as public domain. */
    readonly curatorPublicDomain?: boolean | null;
    /** The page's host, in the form that the lists store. */
    readonly site?: string | null;
    /** `paid` and `metered` are the two clear paid signals. */
    readonly payment?: 'free' | 'paid' | 'metered' | null;
    readonly publisherOptOut?: boolean | null;
    readonly aiOptOut?: boolean | null;
    /** A recipe that a paid publisher is known for. */
    readonly paidSignature?: boolean | null;
    /** The page's own date, `YYYY-MM-DD`. */
    readonly publishedOn?: string | null;
    /** The day any cook first imported this page, `YYYY-MM-DD`. */
    readonly firstImportedOn?: string | null;
}

/** The three lists that are kept as data. */
export interface SourceLists {
    readonly paidSite: ReadonlySet<string>;
    readonly federalPublisher: ReadonlySet<string>;
    readonly honouredLicence: ReadonlySet<string>;
}

/** Whether a list of sites holds this site. */
export type ListCovers = (sites: ReadonlySet<string>, site: string) => boolean;

export interface SourceClassification {
    readonly classification: (typeof SOURCE_RECORD_CLASSIFICATIONS)[number];
    /** `paid`: the public version names no site. */
    readonly credit: 'free' | 'paid';
    readonly sourceClass: (typeof SOURCE_RECORD_CLASSES)[number];
}

export type PaidPublicEligibility =
    | { readonly kind: 'allowed' }
    | { readonly kind: 'unknown' }
    | { readonly kind: 'refused'; readonly reason: 'publisherOptOut' | 'aiOptOut' | 'paidSignature' }
    /** `holdEndsOn` is there only when the page's own date is known. */
    | { readonly kind: 'refused'; readonly reason: 'paidRecent'; readonly holdEndsOn?: string };

/** The signals whose absence from a reading means that nobody knows whether the page may be named (FR-012b). */
const hasUnreadSignal = (facts: SourceFacts): boolean =>
    [facts.payment, facts.publisherOptOut, facts.aiOptOut, facts.paidSignature].includes(undefined);

const isClearlyPaid = (facts: SourceFacts): boolean => facts.payment === 'paid' || facts.payment === 'metered';

/** A licence address without its scheme and final slash, in one case. */
const licenceKey = (address: string): string => {
    const lower = address.trim().toLowerCase();
    const scheme = ['https://', 'http://'].find((prefix) => lower.startsWith(prefix));
    const bare = scheme === undefined ? lower : lower.slice(scheme.length);

    return bare.endsWith('/') ? bare.slice(0, -1) : bare;
};

/** ADR-0093 section 3: a licence with NonCommercial or NoDerivatives terms never counts, whatever the list holds. */
const isRestrictedLicence = (key: string): boolean =>
    key.split('/').some((part) => part.split('-').some((term) => term === 'nc' || term === 'nd'));

const isHonouredLicence = (licence: string, honoured: ReadonlySet<string>): boolean => {
    const key = licenceKey(licence);

    return !isRestrictedLicence(key) && [...honoured].some((listed) => licenceKey(listed) === key);
};

/** The open facts that are about the page's text, and not about who holds the site. */
const statesAnOpenWork = (facts: SourceFacts, lists: SourceLists, covers: ListCovers): boolean =>
    facts.curatorPublicDomain === true ||
    (typeof facts.licence === 'string' && isHonouredLicence(facts.licence, lists.honouredLicence)) ||
    (typeof facts.site === 'string' && covers(lists.federalPublisher, facts.site));

/**
 * Open, third-party or paid. When in doubt, not open.
 *
 * The cook's own claimed site is open whatever else holds, because the words are the cook's own. For the other open facts a
 * clear paid sign wins, and a site on the paid list stays third-party.
 */
function classificationOf(
    facts: SourceFacts,
    onPaidList: boolean,
    lists: SourceLists,
    covers: ListCovers,
): SourceClassification['classification'] {
    if (facts.ownSiteClaim === true) {
        return 'open';
    }

    if (isClearlyPaid(facts)) {
        return 'paid';
    }

    return !onPaidList && statesAnOpenWork(facts, lists, covers) ? 'open' : 'thirdParty';
}

/** Whether the public version may name the site. An open source keeps its credit, because its licence asks for it. */
function creditOf(
    facts: SourceFacts,
    classification: SourceClassification['classification'],
    onPaidList: boolean,
): SourceClassification['credit'] {
    if (classification === 'open') {
        return 'free';
    }

    return classification === 'paid' || onPaidList || hasUnreadSignal(facts) ? 'paid' : 'free';
}

/**
 * What a source is, how it is credited and what kind of place it is.
 *
 * @param facts - What is known of the source.
 * @param lists - The paid sites, the federal publishers and the honoured licences.
 * @param covers - How a list of sites matches a site.
 * @returns The classification. A stated opt-out does not change it: see {@link statedOptOut}.
 */
export function classifySource(facts: SourceFacts, lists: SourceLists, covers: ListCovers): SourceClassification {
    const onPaidList = typeof facts.site === 'string' && covers(lists.paidSite, facts.site);
    const classification = classificationOf(facts, onPaidList, lists, covers);

    return {
        classification,
        credit: creditOf(facts, classification, onPaidList),
        sourceClass: onPaidList ? 'paid_site' : 'site',
    };
}

/** The UTC calendar day of an instant, `YYYY-MM-DD`. */
const dayOf = (instant: number): string => new Date(instant).toISOString().slice(0, 10);

/** Systems write an earlier day, such as the first day of 1970, where they hold no date. */
const EARLIEST_PAGE_DAY = '1990-01-01';

/** A date that can be read: a real calendar day from {@link EARLIEST_PAGE_DAY} to today. Anything else counts as not read. */
const readDay = (day: string | null | undefined, today: string): string | undefined => {
    const parsed = z.iso.date().safeParse(day);

    return parsed.success && parsed.data >= EARLIEST_PAGE_DAY && parsed.data <= today ? parsed.data : undefined;
};

/**
 * Whether a clearly paid page states no date its hold can start from.
 *
 * @param facts - What is known of the source.
 * @param clock - Milliseconds since the epoch.
 * @returns Whether {@link paidPublicEligibility} needs the day of the first import. Pure.
 */
export function lacksHoldStart(facts: SourceFacts, clock: { readonly now: () => number }): boolean {
    return isClearlyPaid(facts) && readDay(facts.publishedOn, dayOf(clock.now())) === undefined;
}

/** The same day of the month, the hold's months later, or that month's last day. In UTC. */
function holdEndOf(start: string): string {
    const from = new Date(start);
    const year = from.getUTCFullYear();
    const month = from.getUTCMonth() + PAID_CONTENT_HOLD_MONTHS;
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

    return dayOf(Date.UTC(year, month, Math.min(from.getUTCDate(), lastDay)));
}

/**
 * The opt-out that the page states. It is the one refusal that an open source is asked about.
 *
 * @param facts - What is known of the source.
 * @returns The refusal, or `undefined` when no opt-out is stated: an unread one states nothing. Pure.
 */
export function statedOptOut(facts: SourceFacts): Extract<PaidPublicEligibility, { kind: 'refused' }> | undefined {
    if (facts.publisherOptOut === true) {
        return { kind: 'refused', reason: 'publisherOptOut' };
    }

    return facts.aiOptOut === true ? { kind: 'refused', reason: 'aiOptOut' } : undefined;
}

/**
 * Whether a public version that Commise writes may be made of this page. A clearly read refusal wins over a signal that was
 * not read, and only a clearly paid page has a signature rule or a hold. A source that is open and is published in the
 * cook's own words asks only {@link statedOptOut}.
 *
 * @param facts - What is known of the source.
 * @param clock - Milliseconds since the epoch.
 * @returns `allowed`, `unknown`, or the first reason that refuses, with the day that ends a hold
 *     when the page's own date gives it.
 */
export function paidPublicEligibility(
    facts: SourceFacts,
    clock: { readonly now: () => number },
): PaidPublicEligibility {
    const optOut = statedOptOut(facts);

    if (optOut !== undefined) {
        return optOut;
    }

    if (isClearlyPaid(facts)) {
        if (facts.paidSignature === true) {
            return { kind: 'refused', reason: 'paidSignature' };
        }

        const today = dayOf(clock.now());
        const published = readDay(facts.publishedOn, today);
        const start = published ?? readDay(facts.firstImportedOn, today);

        if (start === undefined) {
            return { kind: 'refused', reason: 'paidRecent' };
        }

        const holdEndsOn = holdEndOf(start);

        if (today < holdEndsOn) {
            // A date from the first import would tell the cook when somebody else imported the page.
            return { kind: 'refused', reason: 'paidRecent', ...(published === undefined ? {} : { holdEndsOn }) };
        }
    }

    return { kind: hasUnreadSignal(facts) ? 'unknown' : 'allowed' };
}
