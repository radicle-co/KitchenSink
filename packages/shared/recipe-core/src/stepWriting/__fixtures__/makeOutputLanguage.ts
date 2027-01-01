import { parseOutputLanguage, type OutputLanguage } from '../outputLanguage.js';

/** The parsed language of a tag that a test knows to be well formed. */
export function makeOutputLanguage(tag: string): OutputLanguage {
    const language = parseOutputLanguage(tag);

    if (language === undefined) {
        throw new Error('not a language tag');
    }

    return language;
}
