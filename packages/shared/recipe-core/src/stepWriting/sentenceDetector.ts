/**
 * The detector of the language vote over the `eld` library. For servers only: its data takes hundreds of megabytes of
 * memory once loaded, and no app may import it (`languageDetectorImporters.test.ts` in repoGuards).
 *
 * The library's setters are never called: they change the one object that every caller shares.
 *
 * @pattern Adapter — over `eld`, behind the {@link LanguageDetector} port
 */
import { eld } from 'eld/large';

import { languageOf, type LanguageDetector } from './languageVote.js';
import type { OutputLanguage } from './outputLanguage.js';

/** The library's tag for a language, as ours. Throws at load, so that a new version cannot lose one in silence. */
function ours(code: string): OutputLanguage {
    const language = languageOf(code);

    if (language === undefined) {
        throw new Error(`eld names a language that has no tag here: ${code}`);
    }

    return language;
}

const LANGUAGES: ReadonlyMap<string, OutputLanguage> = new Map(
    Object.values(eld.info().Languages).map((code) => [code, ours(code)]),
);

export const sentenceDetector: LanguageDetector = {
    languages: new Set(LANGUAGES.values()),
    read: (text) => {
        const result = eld.detect(text);
        const language = LANGUAGES.get(result.language);

        if (language === undefined) {
            return undefined;
        }

        const scores = result.getScores();
        const others = Object.entries(scores).filter(([code]) => code !== result.language);

        return { language, margin: scores[result.language] - Math.max(0, ...others.map(([, score]) => score)) };
    },
};
