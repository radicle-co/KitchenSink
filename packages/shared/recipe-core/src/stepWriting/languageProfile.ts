/**
 * What the platform knows about writing a language: its script and how its text is cut. No entry is written by hand.
 * For servers only: Hermes, the phone app's engine, has no `Intl.Segmenter`.
 *
 * @pattern Adapter
 */
import type { OutputLanguage } from './outputLanguage.js';

/** The script and the two cuts of one language. */
interface LanguageProfile {
    /**
     * The ISO 15924 script the language is LIKELY written in (`sr` gives Cyrillic, and Serbian is also written in
     * Latin), so no check may refuse a text by it.
     */
    readonly script: string;
    /** The sentences of a text, without the white space around them. */
    readonly sentencesOf: (text: string) => readonly string[];
    /** The words of a text, by the platform's rules. Never for a fingerprint, whose words must not move with Node. */
    readonly wordsOf: (text: string) => readonly string[];
}

/**
 * The profile of a language.
 *
 * @param tag - The language.
 * @returns The profile, or `undefined` when the platform does not know the language. Pure.
 */
export function languageProfile(tag: OutputLanguage): LanguageProfile | undefined {
    // Asked first: the segmenter takes any tag and silently cuts an unknown one as the default language does.
    if (Intl.Segmenter.supportedLocalesOf([tag]).length === 0) {
        return undefined;
    }

    const { script } = new Intl.Locale(tag).maximize();

    if (script === undefined) {
        return undefined;
    }

    const sentences = new Intl.Segmenter(tag, { granularity: 'sentence' });
    const words = new Intl.Segmenter(tag, { granularity: 'word' });

    return {
        script,
        sentencesOf: (text) =>
            Array.from(sentences.segment(text), ({ segment }) => segment.trim()).filter((sentence) => sentence !== ''),
        wordsOf: (text) =>
            Array.from(words.segment(text))
                .filter(({ isWordLike }) => isWordLike === true)
                .map(({ segment }) => segment),
    };
}
