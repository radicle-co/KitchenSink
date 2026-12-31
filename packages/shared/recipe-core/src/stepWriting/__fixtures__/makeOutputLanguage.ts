/** A parsed output language for a test. */
import { parseOutputLanguage, type OutputLanguage } from '../outputLanguage.js';

export function makeOutputLanguage(tag: string): OutputLanguage {
    const language = parseOutputLanguage(tag);

    if (language === undefined) {
        throw new Error('not a language tag');
    }

    return language;
}
