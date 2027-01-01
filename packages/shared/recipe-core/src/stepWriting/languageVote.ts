/**
 * The language of a recipe's steps, decided from the language of each sentence (`003B-FR-012c`), and the same rule as a
 * check of a written answer (`027-FR-040`). A detector reads one sentence; every rule about what its readings mean is
 * here. The constants were set on the fixtures of `__tests__/fixtures/languageCalibration/`, see `record.md` there.
 *
 * Known limit: the detector may read only the start of a long text. So a long sentence counts with all its letters for
 * the language it opens in, and where no language leads, the whole text is judged by its start.
 *
 * For servers, because it needs `Intl.Segmenter`.
 *
 * @pattern Policy
 * @pattern Ports and Adapters — {@link LanguageDetector} is the port
 */
import { NO_SPACE_SCRIPTS } from './characterClasses.js';
import { digitMeasuresOf } from './digitMeasures.js';
import { nameFinder } from './namesInText.js';
import { parseOutputLanguage, type OutputLanguage } from './outputLanguage.js';
import { readingCopyOf } from './readingCopy.js';

/** What a detector says about one text. */
export interface SentenceReading {
    readonly language: OutputLanguage;
    /** The best language's score less the second best's. */
    readonly margin: number;
}

/** Names the language of one text. */
export interface LanguageDetector {
    /** Every language it can name. */
    readonly languages: ReadonlySet<OutputLanguage>;
    /** `undefined` when it names none. */
    readonly read: (text: string) => SentenceReading | undefined;
}

/** A sentence counts as read with confidence from this margin. The one threshold. */
export const MIN_MARGIN = 0.03;

/** A shorter sentence is not read: the detector reads groups of bytes, so the measure is UTF-8 bytes of letters. */
const MIN_LETTER_BYTES = 14;

/** A longer tag names no language: a page writes it, and the platform's canonicalization is quadratic in its length. */
const MAX_TAG_LENGTH = 100;

/** Tags that the platform has a name for and that name no one language. */
const NO_ONE_LANGUAGE: ReadonlySet<string> = new Set(['mul', 'zxx']);

const LETTER_OR_MARK = /[\p{L}\p{M}]/gu;

/** A letter of these scripts says about as much as two of another. */
const WIDE_LETTER = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;

/**
 * A hashtag or an at-name. In a script without spaces nothing shows where it ends, so there only its sign is taken.
 */
const TAG_OR_NAME = new RegExp(String.raw`[#@](?:(?![${NO_SPACE_SCRIPTS}])[\p{L}\p{M}\p{Nd}_])*`, 'gu');

/**
 * The language a tag names, in the short form that a detector answers in: no region, no script, and `no` for `nb`.
 *
 * @param tag - A tag as a page or a library writes it (`es_MX`, `iw`, `cmn-Hans`).
 * @returns The language, or `undefined` when the tag names none. Pure.
 */
export function languageOf(tag: string): OutputLanguage | undefined {
    if (tag.length > MAX_TAG_LENGTH) {
        return undefined;
    }

    let canonical: string | undefined;

    try {
        canonical = Intl.getCanonicalLocales(tag.trim().replaceAll('_', '-')).at(0);
    } catch (error) {
        if (error instanceof RangeError) {
            return undefined;
        }

        throw error;
    }

    const primary = canonical?.split('-').at(0) ?? '';
    const language = parseOutputLanguage(primary === 'nb' ? 'no' : primary);

    if (language === undefined || NO_ONE_LANGUAGE.has(language)) {
        return undefined;
    }

    const names = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' });

    return names.of(language) === undefined ? undefined : language;
}

/** The text with each of `places`, which are in order and apart, as one space. Pure. */
function without(text: string, places: readonly { readonly at: number; readonly length: number }[]): string {
    const kept: string[] = [];
    let end = 0;

    for (const { at, length } of places) {
        kept.push(text.slice(end, at));
        end = at + length;
    }

    kept.push(text.slice(end));

    return kept.join(' ');
}

/** The tag for "no language is known yet", which the name finder takes while the vote has none. Pure. */
function undetermined(): OutputLanguage {
    const tag = parseOutputLanguage('und');

    if (tag === undefined) {
        throw new Error('the platform refuses the tag for an undetermined language');
    }

    return tag;
}

/**
 * The steps without what says nothing about their language: links, hashtags, at-names, the ingredient names, and numbers
 * with their unit symbols. Each step is cut alone and they are joined after, by a line break, which ends a sentence:
 * joined first, a number at one step's end and a unit or a dash at the next one's start would read as one measure.
 * Pure.
 */
function cutText(steps: readonly string[], ingredientNames: readonly string[], language: OutputLanguage): string {
    const findNames = nameFinder(ingredientNames, language);

    return steps
        .map((step) => {
            const copy = readingCopyOf(step).replace(TAG_OR_NAME, ' ');
            const nameless = without(copy, findNames(copy));

            return without(nameless, digitMeasuresOf(nameless));
        })
        .join('\n');
}

/** A sentence that the detector named, with how much text it is. */
interface ReadSentence extends SentenceReading {
    readonly size: number;
}

/** Each sentence that is long enough to be read and that the detector names. Pure when the detector is. */
function readSentences(text: string, detector: LanguageDetector): readonly ReadSentence[] {
    const bytes = new TextEncoder();
    const sentences = new Intl.Segmenter('und', { granularity: 'sentence' });

    return Array.from(sentences.segment(text), ({ segment }) => {
        const letters = segment.match(LETTER_OR_MARK)?.join('') ?? '';

        if (bytes.encode(letters).length < MIN_LETTER_BYTES) {
            return undefined;
        }

        const reading = detector.read(segment);
        const size = Array.from(letters).length + (letters.match(WIDE_LETTER)?.length ?? 0);

        return reading === undefined ? undefined : { ...reading, size };
    }).filter((sentence) => sentence !== undefined);
}

/** The text of each language among `sentences`, in the order of each one's first sentence. Pure. */
function sizeByLanguage(sentences: readonly ReadSentence[]): ReadonlyMap<OutputLanguage, number> {
    const sizes = new Map<OutputLanguage, number>();

    for (const { language, size } of sentences) {
        sizes.set(language, (sizes.get(language) ?? 0) + size);
    }

    return sizes;
}

const total = (sizes: Iterable<number>): number => Array.from(sizes).reduce((sum, size) => sum + size, 0);

/**
 * The languages with the most text among the confident sentences, the first confident one first. None when the result
 * would rest on too little:
 * - the doubted sentences could turn it: if those that read best as another language all belonged to the strongest
 *   other language, that one would hold more text than the leader;
 * - three or more languages are confident and the leader has less than half of the confident text. A mix of two keeps
 *   its leader.
 * Pure.
 */
function leadersOf(sentences: readonly ReadSentence[]): readonly OutputLanguage[] {
    const confident = sizeByLanguage(sentences.filter((sentence) => sentence.margin >= MIN_MARGIN));
    const doubted = sizeByLanguage(sentences.filter((sentence) => sentence.margin < MIN_MARGIN));
    const most = Math.max(0, ...confident.values());
    const leaders = [...confident].filter(([, size]) => size === most).map(([language]) => language);
    const first = leaders.at(0);

    if (first === undefined) {
        return [];
    }

    const own = most + (doubted.get(first) ?? 0);
    const doubtedElsewhere = total(doubted.values()) - (doubted.get(first) ?? 0);
    const rival = Math.max(0, ...[...confident].filter(([language]) => language !== first).map(([, size]) => size));
    const scattered = confident.size >= 3 && most * 2 < total(confident.values());

    return doubtedElsewhere + rival > own || scattered ? [] : leaders;
}

/** Indonesian reads as Malay, as strongly as Malay does; and the detector knows Serbian in Cyrillic only. Pure. */
function isUnsafeAnswer(decided: string | undefined, page: string | undefined): boolean {
    return (decided === 'ms' && page !== 'ms') || (decided === 'hr' && page === 'sr');
}

/** What the vote reads. */
interface LanguageSource {
    readonly steps: readonly string[];
    readonly ingredientNames: readonly string[];
    /** What the page says about itself, as it wrote it. */
    readonly pageLanguage: string | undefined;
}

/**
 * The language of a recipe's steps. A wrong language is worse than none, so each doubt answers "not sure".
 *
 * @param source - The steps, the names of the ingredient lines and the page's own language.
 * @param detector - Reads one sentence.
 * @returns The language, or `undefined` when it is not sure. Pure when the detector is.
 */
export function decideLanguage(
    { steps, ingredientNames, pageLanguage }: LanguageSource,
    detector: LanguageDetector,
): OutputLanguage | undefined {
    const page = pageLanguage === undefined ? undefined : languageOf(pageLanguage);

    // The detector would name a neighbour of a language it does not know, with confidence.
    if (page !== undefined && !detector.languages.has(page)) {
        return undefined;
    }

    const text = cutText(steps, ingredientNames, undetermined());
    const leaders = leadersOf(readSentences(text, detector));
    let decided = page !== undefined && leaders.includes(page) ? page : leaders.at(0);

    if (decided === undefined && page !== undefined && detector.read(text)?.language === page) {
        decided = page;
    }

    return isUnsafeAnswer(decided, page) ? undefined : decided;
}

/** What the answer check reads. */
interface WrittenAnswer {
    readonly steps: readonly string[];
    readonly ingredientNames: readonly string[];
    /** The recipe's language. */
    readonly language: OutputLanguage;
}

/**
 * Whether a written answer is in the recipe's language. It is refused only when another language leads.
 *
 * @param answer - The written steps, the ingredient names and the recipe's language.
 * @param detector - Reads one sentence.
 * @returns `wrongLanguage` or `passes`. Pure when the detector is.
 */
export function checkAnswerLanguage(
    { steps, ingredientNames, language }: WrittenAnswer,
    detector: LanguageDetector,
): 'passes' | 'wrongLanguage' {
    const leaders = leadersOf(readSentences(cutText(steps, ingredientNames, language), detector));

    return leaders.length === 0 || leaders.includes(language) ? 'passes' : 'wrongLanguage';
}
