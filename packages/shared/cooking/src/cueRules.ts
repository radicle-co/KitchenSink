import { CATALOG_LANGUAGES } from '@kitchensink/recipe-core/locales/route-locales';

import { readDonenessCue } from './doneCue.js';
import { isEnglishLine } from './englishLine.js';

/** A language the message catalog holds (ADR-0107). */
export type CatalogLanguage = (typeof CATALOG_LANGUAGES)[number];

/** What one language needs to quote a step line: whether the whole line is in it, and how its cue is read. */
export interface CueRuleSet {
    readonly isLineInLanguage: (line: string) => boolean;
    readonly readCue: typeof readDonenessCue;
}

/** The rule table the facade reads. Its shape is the one shape a rule table takes. */
export type CueRules = Readonly<Record<CatalogLanguage, CueRuleSet | 'fallback'>>;

/**
 * The cue rules of each catalog language, or an explicit `'fallback'` (today's alarm body). The Record is exhaustive on
 * purpose: a new catalog language does not compile until someone chooses (R5, staff decision 11).
 *
 * DESIGN PATTERN: Registry of Strategies, keyed by the catalog-language type.
 */
export const CUE_RULES: CueRules = {
    en: { isLineInLanguage: isEnglishLine, readCue: readDonenessCue },
};
