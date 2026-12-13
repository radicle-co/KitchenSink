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

/**
 * A phrase that may stand between `for` and the time ("for about 25 minutes", "for the last 10 minutes"). The left of
 * the time is an allow-list (R4-10): every list of words that make a time NOT this action's length leaked, because that
 * set is open in English.
 */
export const TIME_APPROXIMATIONS: readonly string[] = [
    'about',
    'around',
    'roughly',
    'approximately',
    'another',
    'a further',
    'an extra',
    'at least',
    'up to',
    'a good',
    'the remaining',
    'the last',
];

/** A connector that may open the line before its one word ("Then bake 25 minutes"). */
export const LINE_START_CONNECTORS: readonly string[] = ['then', 'and', 'now'];

/**
 * Words that open a clause with its own event (subordinating conjunctions, and "upon"): a time after one belongs to
 * that event, not to this action (RT11, RT12). Several are homographs ("as", "so", "until"), so the list is precision
 * first (D6): a line holding one gives no quote. `til` is listed once, and the pattern also reads it with a leading
 * apostrophe (' \u2018 \u2019 \u02BC).
 */
export const SUBORDINATORS: readonly string[] = [
    'after',
    'once',
    'when',
    'whenever',
    'as soon as',
    'since',
    'before',
    'while',
    'whilst',
    'as',
    'until',
    'till',
    'til',
    'upon',
    'by the time',
    'so',
    'so that',
    'as long as',
    'now that',
];

/** A relative pronoun, a closed class: the time in its clause describes the food, not the action (RT12 d). */
export const RELATIVE_PRONOUNS: readonly string[] = ['which', 'that', 'who', 'whose', 'where'];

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

/** `for` right before the time, with at most one approximation phrase between them. */
const AFTER_FOR = new RegExp(
    String.raw`(?:^|[^${LETTER_OR_JOINER}])for\s+(?:(?:${anyOf(TIME_APPROXIMATIONS)})\s+)?$`,
    'iu',
);

const CONNECTORS = anyOf(LINE_START_CONNECTORS);

/**
 * Exactly one word at the line start, after at most one connector: "Bake 25 minutes", "Then bake 25 minutes". A
 * connector is never the one word itself (RT12 c).
 */
const LINE_START_WORD = new RegExp(String.raw`^\s*(?:(?:${CONNECTORS})\s+)?(?!(?:${CONNECTORS})\s)\p{L}+\s+$`, 'iu');

const MARKER_WORDS = anyOf([...SUBORDINATORS, ...RELATIVE_PRONOUNS])
    .replace(/ /gu, String.raw`\s+`)
    .replace(/(?<![\p{L}])til(?![\p{L}])/gu, String.raw`['\u2018\u2019\u02BC]?til`);

/** A marker at the start of a line, or as a word anywhere in it. An apostrophe ends it: "that's" is a marker (RT13). */
const MARKER = new RegExp(String.raw`(?:^|[^${LETTER_OR_JOINER}])(?:${MARKER_WORDS})(?![\p{L}\-])`, 'iu');
const LINE_STARTS_WITH_MARKER = new RegExp(String.raw`^\s*(?:${MARKER_WORDS})(?![${LETTER_OR_JOINER}])`, 'iu');
const SEPARATORS = /[,;:]/gu;
const CONNECTOR_START = new RegExp(String.raw`^\s*(?:${CONNECTORS})(?![${LETTER_OR_JOINER}])`, 'iu');

/**
 * Whether the line is a lead-in clause (RT12 a): it STARTS with a marker, has exactly one separator before the time,
 * and no marker after that separator ("After adding the cheese, bake for 20 minutes until golden.").
 */
function isLeadInClause(beforeTime: string): boolean {
    const separators = [...beforeTime.matchAll(SEPARATORS)];
    const [only] = separators;

    return (
        LINE_STARTS_WITH_MARKER.test(beforeTime) &&
        separators.length === 1 &&
        only !== undefined &&
        !MARKER.test(beforeTime.slice(only.index + 1))
    );
}

/** Whether a marker before the time keeps it from being this action's length: any marker, but a lead-in clause. */
function hasBlockingMarker(beforeTime: string): boolean {
    return MARKER.test(beforeTime) && !isLeadInClause(beforeTime);
}

/**
 * Whether the time's clause is a reduced relative (RT12 e): it starts after a separator AND a comma stands between the
 * time and `until`, so it must start with a connector ("Season the chicken, then roast for 1 hour, until ...").
 */
function isReducedRelative(beforeTime: string, commaBeforeUntil: boolean): boolean {
    const lastSeparator = [...beforeTime.matchAll(SEPARATORS)].at(-1);

    return (
        commaBeforeUntil &&
        lastSeparator !== undefined &&
        !CONNECTOR_START.test(beforeTime.slice(lastSeparator.index + 1))
    );
}

/** Whether the words before the time say it is this action's whole length (R4-10, RT11, RT12). */
function isWholeLength(beforeTime: string): boolean {
    return (AFTER_FOR.test(beforeTime) || LINE_START_WORD.test(beforeTime)) && !hasBlockingMarker(beforeTime);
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
 * per-repeat time, a marker before the time, a reduced relative, and any line holding a negation or a condition give
 * none.
 *
 * DESIGN PATTERN: Specification over allow-lists of cue patterns; the 'en' Strategy of `CUE_RULES`.
 *
 * @param line - The step line, as given (never trimmed here).
 * @param reading - The line's one reading, whose span the reader starts after.
 * @returns The offsets of the cue in `line` (the cue words, without a trailer), or `undefined`. Pure.
 */
export function readDonenessCue(line: string, reading: OneReading): ReadingSpan | undefined {
    const beforeTime = line.slice(0, reading.span.start);

    if (reading.perRepeat === true || !isWholeLength(beforeTime) || NEGATION.test(line)) {
        return undefined;
    }

    const before = BEFORE_UNTIL.exec(line.slice(reading.span.end));

    if (before === null || (before.at(1) !== undefined && before.at(2) !== undefined)) {
        return undefined;
    }

    const commaBeforeUntil = before.at(1) !== undefined || before.at(2) !== undefined;

    if (isReducedRelative(beforeTime, commaBeforeUntil)) {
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
