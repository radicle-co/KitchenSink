/** What a plan decides for one tier (the Playwright specs, or the Maestro flows). */
export interface Pick {
    readonly id: string;
    /** Why it runs, in the words of the changes that selected it. */
    readonly because: string;
}

export type TierSelection =
    /** Run the whole tier. A reason per change that cannot be narrowed. */
    | { readonly kind: 'all'; readonly reasons: readonly string[] }
    /** Run these. Zero picks means none. */
    | { readonly kind: 'some'; readonly picks: readonly Pick[] };

export interface Plan {
    readonly web: TierSelection;
    readonly mobile: TierSelection;
    /** Things the caller should see: a selector that failed and fell back to the full suite, for one. */
    readonly warnings: readonly string[];
    /** Changed files the phone tier selected nothing for by their path, so a run can name them. Absent when none. */
    readonly skipped?: readonly string[];
    /**
     * Set when the phone tier runs everything only for source files the graph cannot place: what to run instead if the
     * app's bundle holds none of `files`. The reader that can build the bundle decides.
     */
    readonly unbundled?: {
        readonly files: readonly string[];
        readonly mobile: Extract<TierSelection, { kind: 'some' }>;
    };
}

/**
 * The plan that runs everything.
 *
 * @param reason - Why.
 * @param warnings - Anything the caller should see with it.
 * @returns A plan with both tiers whole.
 */
export function fullPlan(reason: string, warnings: readonly string[] = []): Plan {
    return { web: { kind: 'all', reasons: [reason] }, mobile: { kind: 'all', reasons: [reason] }, warnings };
}
