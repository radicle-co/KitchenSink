/**
 * What the facts of an imported recipe's page allow: whether it is open, third-party or paid, and whether a paid page may go
 * public (ADR-0093 sections 3 and 5, spec 003B FR-010 to FR-017).
 *
 * @pattern Specification
 */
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
    | { readonly kind: 'refused'; readonly reason: 'paidRecent'; readonly holdEndsOn: string };

export function classifySource(facts: SourceFacts, lists: SourceLists, covers: ListCovers): SourceClassification {
    throw new Error(`not built: ${String([facts, lists, covers].length)}`);
}

export function paidPublicEligibility(
    facts: SourceFacts,
    clock: { readonly now: () => number },
): PaidPublicEligibility {
    throw new Error(`not built: ${String([facts, clock].length)}`);
}
