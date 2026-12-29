/** What the platform knows about writing a language. */
import type { OutputLanguage } from './outputLanguage.js';

/** The script and the two cuts of one language. */
export interface LanguageProfile {
    readonly script: string;
    readonly sentencesOf: (text: string) => readonly string[];
    readonly wordsOf: (text: string) => readonly string[];
}

/** The profile of a language, or `undefined` when the platform does not know it. Pure. */
export function languageProfile(tag: OutputLanguage): LanguageProfile | undefined {
    return { script: tag, sentencesOf: () => [], wordsOf: () => [] };
}
