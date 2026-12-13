import { escapeRegExp } from '@kitchensink/recipe-core/parsing/escape-regexp';

import { TEMPERATURE_SOURCE } from './temperature.js';
import type { OneReading, ReadingSpan } from './durationReading.js';

/**
 * Doneness cues the cook can see, feel, smell or measure, after "until". Precision first (D6): a sign that is not
 * here ("thick", "stiff", "elastic" alone) gives today's alarm body, and a word joins only by a reviewed change with a row in
 * `doneCue.test.ts` and a label in the corpus.
 */
export const CUE_WORDS: readonly string[] = [
    'golden',
    'brown',
    'browned',
    'crisp',
    'crispy',
    'tender',
    'set',
    'opaque',
    'translucent',
    'soft',
    'fragrant',
    'thickened',
    'firm',
    'puffed',
    'al dente',
];

/** Words that may stand in front of a cue word and stay part of the cue ("lightly browned", "golden brown"). */
export const CUE_MODIFIERS: readonly string[] = [
    'lightly',
    'deeply',
    'evenly',
    'nicely',
    'well',
    'just',
    'fully',
    'completely',
    'dark',
    'light',
    'pale',
    'golden',
];

/** Qualifiers that may follow a cue and are left out of it ("golden on top"). */
export const CUE_TRAILERS: readonly string[] = [
    'on top',
    'on both sides',
    'around the edges',
    'all over',
    'underneath',
    'on the outside',
    'in the thickest part',
    'in the center',
    'in the centre',
    'to the touch',
];

/** Longer subjects of a thermometer reading, beside the one-word subject phrase of R4-5 ("the oil reaches 180 °C"). */
export const TEMPERATURE_SUBJECTS: readonly string[] = ['it', 'they', 'the thermometer', 'the internal temperature'];

/** The verbs of a thermometer reading. */
export const TEMPERATURE_VERBS: readonly string[] = ['reaches', 'reach', 'reads', 'read'];

/**
 * What ends the clause after "until". The cue must be in the first clause, so a cue after one of these belongs to a
 * later action (RT2, RT9). There is no verb list: a missed case gives today's body, never a later action's cue.
 */
export const CLAUSE_ENDERS: readonly string[] = [
    ',',
    ';',
    ':',
    '(',
    '—',
    '–',
    '.',
    'then',
    'and',
    'or',
    'while',
    'before',
    'after',
    'meanwhile',
    'until',
    'till',
];

/** Words that make the whole line a negation or a condition ("n't" is matched apart, inside a word). */
export const NEGATIONS: readonly string[] = ['not', 'never', 'if', 'cannot', 'unless', 'no longer'];

/** What the subject of a cue may be said to do ("the crust turns golden"). */
export const SUBJECT_VERBS: readonly string[] = ['is', 'are', 'turns', 'turn', 'looks', 'look', 'becomes', 'become'];

/** A word right before the time that makes it a repeat ("every 5 minutes"), so the time is no length of this step. */
export const REPEAT_WORDS: readonly string[] = ['every', 'once', 'twice', 'each'];

/** A preposition ANYWHERE before the time in its clause that dates a LATER step ("turn after the first 3 minutes"). */
export const CLAUSE_WIDE_PREPOSITIONS: readonly string[] = ['after'];

/** A preposition directly before the time (with an optional adverb between) that dates a later step ("at about 4"). */
export const DIRECT_PREPOSITIONS: readonly string[] = ['at'];

/** Words that may stand between a direct preposition and the time ("at about 3 minutes"). */
export const TIMING_ADVERBS: readonly string[] = ['about', 'around', 'roughly', 'approximately', 'another'];

const anyOf = (words: readonly string[]): string => words.map(escapeRegExp).join('|');

const LETTER_OR_JOINER = String.raw`\p{L}'\-`;
const MODIFIERS = String.raw`(?:(?:${anyOf(CUE_MODIFIERS)})[\s-]+)*`;
const ADJECTIVE = String.raw`${MODIFIERS}(?:${anyOf(CUE_WORDS)})`;
const ADJECTIVES = String.raw`${ADJECTIVE}(?:\s+and\s+${ADJECTIVE})*`;
/** The ONE subject allow-list (R4-1, R4-5): "it" or "they", or "the", "its" or "their" and one word. */
const SUBJECT_PHRASE = String.raw`(?:(?:it|they)|(?:the|its|their)\s+\p{L}+)`;
const CUE_EVENTS = [
    String.raw`(?:stiff|soft)\s+peaks\s+(?:form|hold)`,
    String.raw`${SUBJECT_PHRASE}\s+(?:${anyOf(SUBJECT_VERBS)})\s+elastic`,
    String.raw`(?:the\s+)?(?:juices\s+(?:run|are)|juice\s+(?:runs|is))\s+clear`,
    String.raw`(?:a|the)\s+(?:skewer|toothpick|knife|cake\s+tester)(?:\s+inserted\s+(?:in|into)\s+the\s+(?:center|centre|middle))?\s+comes\s+out\s+clean`,
    String.raw`(?:${anyOf(TEMPERATURE_SUBJECTS)}|${SUBJECT_PHRASE})\s+(?:${anyOf(TEMPERATURE_VERBS)})\s+${TEMPERATURE_SOURCE}`,
];

/**
 * What may stand between "until" and an adjective cue: nothing, or ONE subject phrase ("it is", "the crust turns"). A
 * cue that does not start the clause belongs to a later action (R4-1), and there is no verb list to say which.
 */
const SUBJECT = String.raw`${SUBJECT_PHRASE}\s+(?:${anyOf(SUBJECT_VERBS)})\s+`;

/** A cue that STARTS its clause and ENDS it, with an optional trailer after it. Group 1 is the subject, group 2 the adjective cue, group 3 an event cue with its own subject. */
const CUE = new RegExp(
    String.raw`^(${SUBJECT})?(${ADJECTIVES})(?=(?:\s+(?:${anyOf(CUE_TRAILERS)}))?\s*$)|^(${CUE_EVENTS.join('|')})(?=(?:\s+(?:${anyOf(CUE_TRAILERS)}))?\s*$)`,
    'iu',
);

const ENDER = new RegExp(
    CLAUSE_ENDERS.map((ender) => {
        if (/^[a-z]+$/u.test(ender)) {
            return String.raw`\b${ender}\b`;
        }

        return ender === '.' ? String.raw`\.(?!\d)` : escapeRegExp(ender);
    }).join('|'),
    'giu',
);

const REPEAT = new RegExp(String.raw`(?:^|[^${LETTER_OR_JOINER}])(?:${anyOf(REPEAT_WORDS)})\s+$`, 'iu');

const LATER_STEP_DIRECT = new RegExp(
    String.raw`(?:^|[^${LETTER_OR_JOINER}])(?:${anyOf(DIRECT_PREPOSITIONS)})\s+(?:(?:${anyOf(TIMING_ADVERBS)})\s+)?$`,
    'iu',
);

const LATER_STEP_CLAUSE = new RegExp(
    String.raw`(?:^|[^${LETTER_OR_JOINER}])(?:${anyOf(CLAUSE_WIDE_PREPOSITIONS)})(?![${LETTER_OR_JOINER}])`,
    'iu',
);

/** The part of `text` after its last comma, semicolon or colon: the clause the time stands in. */
function lastClause(text: string): string {
    return text.slice(Math.max(text.lastIndexOf(','), text.lastIndexOf(';'), text.lastIndexOf(':')) + 1);
}

/** Whether the time only dates a later step: "turn after the first 3 minutes", "at about 4 minutes". */
function datesLaterStep(beforeTime: string): boolean {
    return LATER_STEP_DIRECT.test(beforeTime) || LATER_STEP_CLAUSE.test(lastClause(beforeTime));
}

const CUE_WORD_BEFORE_AND = new RegExp(String.raw`(?:^|[^${LETTER_OR_JOINER}])(?:${anyOf(CUE_WORDS)})\s*$`, 'iu');
const CUE_WORD_AFTER_AND = new RegExp(String.raw`^\s+${ADJECTIVE}(?![${LETTER_OR_JOINER}])`, 'iu');

const NEGATION_WORDS = anyOf(NEGATIONS).replace(/ /gu, String.raw`\s+`);
const NEGATION = new RegExp(
    String.raw`(?:^|[^${LETTER_OR_JOINER}])(?:${NEGATION_WORDS})(?![${LETTER_OR_JOINER}])|[\p{L}]n['’]t(?!\p{L})`,
    'iu',
);

const SETTING = String.raw`(?:at|in a)\s+${TEMPERATURE_SOURCE}(?:\s+oven)?`;

/** What may sit between the time and "until": a comma, a setting, "and" or "or" ("or until"), and nothing else. */
const BEFORE_UNTIL = new RegExp(String.raw`^(,)?(?:\s+${SETTING})?(,)?(?:\s+(?:and|or))?\s+(?:until|till)\s+`, 'iu');

/** A second cue clause: the clause that ended at "or" (or ", or") goes on with "until". */
const OR_UNTIL = /^,?\s*or\s+(?:until|till)\s+/iu;

/** The end of the clause that starts at `from`: the first ender, except an "and" that joins two cue words. */
function clauseEnd(line: string, from: number): number {
    for (const ender of line.slice(from).matchAll(ENDER)) {
        const at = from + ender.index;
        const joinsCues =
            ender[0].toLowerCase() === 'and' &&
            CUE_WORD_BEFORE_AND.test(line.slice(from, at)) &&
            CUE_WORD_AFTER_AND.test(line.slice(at + ender[0].length));

        if (!joinsCues) {
            return at;
        }
    }

    return line.length;
}

/**
 * Reads the doneness cue of the clause that follows a step line's one time: "until golden", "until the juices run
 * clear", "until it reaches 74 °C". Everything else gives `undefined`, and today's alarm body shows (D6).
 *
 * The rule is an allow-list on both sides of "until" (R2-1). Between the time and "until" only a comma, a setting
 * ("at 180 °C"), "and" or "or" may sit. After "until" the cue must END the first clause, before any `, ; : then and or`
 * (an "and" joining two cue words, and a second "or until" clause, are the only exceptions). A cue before the time, a
 * per-repeat time, and any line holding a negation or a condition give none.
 *
 * DESIGN PATTERN: Specification over allow-lists of cue patterns; the 'en' Strategy of `CUE_RULES`.
 *
 * @param line - The step line, as given (never trimmed here).
 * @param reading - The line's one reading, whose span the reader starts after.
 * @returns The offsets of the cue in `line` (the cue words, without a trailer), or `undefined`. Pure.
 */
export function readDonenessCue(line: string, reading: OneReading): ReadingSpan | undefined {
    const beforeTime = line.slice(0, reading.span.start);

    if (reading.perRepeat === true || REPEAT.test(beforeTime) || datesLaterStep(beforeTime) || NEGATION.test(line)) {
        return undefined;
    }

    const before = BEFORE_UNTIL.exec(line.slice(reading.span.end));

    if (before === null || (before.at(1) !== undefined && before.at(2) !== undefined)) {
        return undefined;
    }

    let from = reading.span.end + before[0].length;

    for (;;) {
        const end = clauseEnd(line, from);
        const found = CUE.exec(line.slice(from, end));

        if (found !== null) {
            const subject = found.at(1) ?? '';
            const cue = found.at(2) ?? found.at(3) ?? '';
            const start = from + subject.length;

            return { start, end: start + cue.length };
        }

        const next = OR_UNTIL.exec(line.slice(end));

        if (next === null) {
            return undefined;
        }

        from = end + next[0].length;
    }
}
