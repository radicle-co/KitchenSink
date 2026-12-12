import { countGraphemes } from 'unicode-segmenter/grapheme';

import { CUE_RULES, type CatalogLanguage, type CueRules } from './cueRules.js';
import { sourceLineOf } from './sourceLine.js';

/** The longest line the alarm quotes, in user-perceived characters (R4). A longer line gives today's body. */
export const CUE_LINE_MAX_GRAPHEMES = 160;

/** What the facade needs to decide whether a ring quotes a line. */
export interface StepCueInput {
    readonly lines: readonly string[];
    readonly timerSeconds: number | undefined;
    readonly lineIndex: number | null;
    readonly language: CatalogLanguage;
}

/**
 * The step line a ring quotes, or `undefined` for today's alarm body.
 *
 * DESIGN PATTERN: a chain of Specifications in a fixed order (source line, length, language gate, reader). It fails
 * closed and never throws. The rule set is read from a Registry of Strategies, injected for tests.
 *
 * @param input - The step's lines, stored timer, stored line index and the catalog language of the shown text.
 * @param rules - The rule table. Defaults to {@link CUE_RULES}; the parameter exists so tests can inject a table.
 * @returns The very string of the source line, unchanged (D4), when its time starts a doneness cue, it is at most
 * {@link CUE_LINE_MAX_GRAPHEMES} graphemes, and the whole line is in the language. Otherwise `undefined`. Pure.
 */
export function stepCueLine(input: StepCueInput, rules: CueRules = CUE_RULES): string | undefined {
    // A language the table lacks (a locale mapped at run time) is `undefined` at run time, whatever the Record type says.
    const rule = rules[input.language] as CueRules[CatalogLanguage] | undefined;
    const source = sourceLineOf(input);

    if (
        rule === undefined ||
        rule === 'fallback' ||
        source === undefined ||
        countGraphemes(source.line) > CUE_LINE_MAX_GRAPHEMES
    ) {
        return undefined;
    }

    return rule.isLineInLanguage(source.line) && rule.readCue(source.line, source.reading) !== undefined
        ? source.line
        : undefined;
}
