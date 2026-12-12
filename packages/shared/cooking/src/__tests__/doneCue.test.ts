/**
 * The doneness-cue reader (plan 0016, KTD3, R2-1). One row per entry of every list the reader holds, so deleting an
 * entry fails a test, and each ender and each negation is a trap that ONLY that entry turns to none. The cue corpus
 * (`doneCues.test.ts`) measures the whole path; these rows pin each rule.
 */
import { describe, expect, it } from 'vitest';

import {
    CLAUSE_ENDERS,
    CUE_MODIFIERS,
    CUE_TRAILERS,
    CUE_WORDS,
    NEGATIONS,
    TEMPERATURE_SUBJECTS,
    TEMPERATURE_VERBS,
    readDonenessCue,
} from '../doneCue.js';
import { readDuration } from '../duration.js';

/** The cue text the reader finds in a line, or `undefined`. */
function cueIn(line: string): string | undefined {
    const reading = readDuration(line);

    if (reading.kind !== 'one') {
        throw new Error(`"${line}" is not one reading`);
    }

    const span = readDonenessCue(line, reading);

    return span === undefined ? undefined : line.slice(span.start, span.end);
}

/** The entries a table holds, so a row table that misses one fails. */
const sorted = (entries: Iterable<string>): readonly string[] => [...entries].sort();

describe('cue words', () => {
    const words = [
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
    ];

    it('has a row for every entry of the list', () => {
        expect(sorted(words)).toEqual(sorted(CUE_WORDS));
    });

    it.each(words)('reads "until %s"', (word) => {
        expect(cueIn(`Cook for 20 minutes until ${word}.`)).toBe(word);
    });

    it.each(words)('reads "%s" only at the end of its clause', (word) => {
        expect(cueIn(`Cook for 20 minutes until ${word} sugar dissolves.`)).toBeUndefined();
    });
});

describe('cue modifiers', () => {
    const modifiers = [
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

    it('has a row for every entry of the list', () => {
        expect(sorted(modifiers)).toEqual(sorted(CUE_MODIFIERS));
    });

    it.each(modifiers)('keeps "%s" in the cue it modifies', (modifier) => {
        expect(cueIn(`Cook for 20 minutes until ${modifier} browned.`)).toBe(`${modifier} browned`);
    });

    it('reads a hyphen as a space inside a modifier', () => {
        expect(cueIn('Cook for 20 minutes until golden-brown.')).toBe('golden-brown');
    });
});

describe('trailers after a cue', () => {
    const trailers = [
        'on top',
        'on both sides',
        'around the edges',
        'all over',
        'underneath',
        'on the outside',
        'in the thickest part',
        'in the center',
        'in the centre',
    ];

    it('has a row for every entry of the list', () => {
        expect(sorted(trailers)).toEqual(sorted(CUE_TRAILERS));
    });

    it.each(trailers)('allows "%s" after the cue and leaves it out of the cue', (trailer) => {
        expect(cueIn(`Cook for 20 minutes until golden ${trailer}.`)).toBe('golden');
    });

    it('refuses a qualifier that is not listed', () => {
        expect(cueIn('Cook for 20 minutes until golden in the oven.')).toBeUndefined();
    });
});

describe('cues made of an event', () => {
    it.each([
        ['the juices run clear', 'Roast for 40 minutes until the juices run clear.'],
        ['juices run clear', 'Roast for 40 minutes until juices run clear.'],
        ['the juice runs clear', 'Roast for 40 minutes until the juice runs clear.'],
        ['the juices are clear', 'Roast for 40 minutes until the juices are clear.'],
        ['a skewer comes out clean', 'Bake for 40 minutes until a skewer comes out clean.'],
        ['a toothpick comes out clean', 'Bake for 40 minutes until a toothpick comes out clean.'],
        ['a knife comes out clean', 'Bake for 40 minutes until a knife comes out clean.'],
        ['the cake tester comes out clean', 'Bake for 40 minutes until the cake tester comes out clean.'],
        [
            'a skewer inserted into the middle comes out clean',
            'Bake for 40 minutes until a skewer inserted into the middle comes out clean.',
        ],
        [
            'a skewer inserted in the centre comes out clean',
            'Bake for 40 minutes until a skewer inserted in the centre comes out clean.',
        ],
    ])('reads %s', (cue, line) => {
        expect(cueIn(line)).toBe(cue);
    });

    it('does not read a skewer that comes out dirty', () => {
        expect(cueIn('Bake for 40 minutes until a skewer comes out wet.')).toBeUndefined();
    });
});

describe('temperature cues', () => {
    const subjects = ['it', 'they', 'the thermometer', 'the internal temperature'];
    const verbs = ['reaches', 'reads'];

    it('has a row for every subject and verb of the lists', () => {
        expect(sorted(subjects)).toEqual(sorted(TEMPERATURE_SUBJECTS));
        expect(sorted(verbs)).toEqual(sorted(TEMPERATURE_VERBS));
    });

    it.each(subjects.flatMap((subject) => verbs.map((verb) => [subject, verb] as const)))(
        'reads "%s %s"',
        (subject, verb) => {
            expect(cueIn(`Roast for 1 hour until ${subject} ${verb} 74 °C.`)).toBe(`${subject} ${verb} 74 °C`);
        },
    );

    it.each(['74°C', '165 °F', '74.5 °C', '74 º C'])('reads the temperature %s', (temperature) => {
        expect(cueIn(`Roast for 1 hour until it reaches ${temperature}.`)).toBe(`it reaches ${temperature}`);
    });

    it('reads no temperature without a unit', () => {
        expect(cueIn('Roast for 1 hour until it reaches 74.')).toBeUndefined();
    });

    it('does not read a bare oven setting as a cue', () => {
        expect(cueIn('Bake for 25 minutes at 200 °C.')).toBeUndefined();
    });
});

describe('what may sit between the time and "until"', () => {
    it.each([
        ['nothing', 'Bake for 25 minutes until golden.'],
        ['a comma', 'Bake for 25 minutes, until golden.'],
        ['a setting with "at"', 'Bake for 25 minutes at 180 °C until golden.'],
        ['a setting with "in a" and "oven"', 'Bake for 25 minutes in a 180 °C oven until golden.'],
        ['a setting in degrees', 'Bake for 25 minutes at 350 degrees until golden.'],
        ['a setting in degrees F', 'Bake for 25 minutes at 350 degrees F until golden.'],
        ['a setting and a comma after it', 'Bake for 25 minutes at 180 °C, until golden.'],
        ['"or"', 'Bake for 25 minutes or until golden.'],
        ['a comma and "or"', 'Bake for 25 minutes, or until golden.'],
        ['"and"', 'Bake for 25 minutes and until golden.'],
        ['"till"', 'Bake for 25 minutes till golden.'],
        ['capital letters', 'Bake for 25 minutes UNTIL GOLDEN.'],
    ])('allows %s', (_what, line) => {
        expect(cueIn(line)?.toLowerCase()).toBe('golden');
    });

    it.each([
        ['two commas', 'Bake for 25 minutes, at 180 °C, until golden.'],
        ['a second action', 'Bake for 25 minutes, then grill until golden.'],
        ['a verb after "and"', 'Bake for 25 minutes and grill until golden.'],
        ['a setting without its unit', 'Bake for 25 minutes at 180 until golden.'],
        ['a cue before the time', 'Bake until golden, about 25 minutes.'],
        ['no "until"', 'Bake for 25 minutes, golden.'],
    ])('refuses %s', (_what, line) => {
        expect(cueIn(line)).toBeUndefined();
    });
});

describe('clause enders after "until"', () => {
    const enders: readonly (readonly [string, string])[] = [
        [',', 'Bake for 20 minutes until risen, the top turns golden.'],
        [';', 'Bake for 20 minutes until risen; the top turns golden.'],
        [':', 'Bake for 20 minutes until risen: the top turns golden.'],
        ['(', 'Bake for 20 minutes until risen (the top turns golden).'],
        ['—', 'Bake for 20 minutes until risen — the top turns golden.'],
        ['–', 'Bake for 20 minutes until risen – the top turns golden.'],
        ['.', 'Bake for 20 minutes until risen. The top turns golden.'],
        ['then', 'Bake for 20 minutes until risen then the top turns golden.'],
        ['and', 'Bake for 20 minutes until risen and the top turns golden.'],
        ['or', 'Bake for 20 minutes until risen or the top turns golden.'],
        ['while', 'Bake for 20 minutes until risen while the top turns golden.'],
        ['before', 'Bake for 20 minutes until risen before the top turns golden.'],
        ['after', 'Bake for 20 minutes until risen after the top turns golden.'],
        ['meanwhile', 'Bake for 20 minutes until risen meanwhile the top turns golden.'],
    ];

    it('has a row for every ender of the list', () => {
        expect(sorted(enders.map(([ender]) => ender))).toEqual(sorted(CLAUSE_ENDERS));
    });

    it.each(enders)('%s ends the clause, so a later cue is not read', (_ender, line) => {
        expect(cueIn(line)).toBeUndefined();
    });

    it('does not end the clause at a decimal point', () => {
        expect(cueIn('Roast for 1 hour until it reaches 74.5 °C.')).toBe('it reaches 74.5 °C');
    });

    it('lets "and" join two cue words', () => {
        expect(cueIn('Toast for 5 minutes until golden and crisp.')).toBe('golden and crisp');
    });

    it('reads the second clause after "or until"', () => {
        expect(cueIn('Bake for 35 minutes until risen or until golden.')).toBe('golden');
        expect(cueIn('Bake for 35 minutes until risen, or until golden.')).toBe('golden');
    });

    it('reads only the first cue clause', () => {
        expect(cueIn('Bake for 20 minutes until golden or until set.')).toBe('golden');
    });

    it('stops at a second clause that is not "or until"', () => {
        expect(cueIn('Bake for 35 minutes until risen and then until golden.')).toBeUndefined();
    });
});

describe('negations and conditions anywhere in the line', () => {
    const negations: readonly (readonly [string, string])[] = [
        ['not', 'Bake for 20 minutes until golden, but do not stir.'],
        ['never', 'Bake for 20 minutes until golden, but never stir.'],
        ['if', 'Bake for 20 minutes until golden, if you like.'],
        ["n't", "Bake for 20 minutes until golden, but don't stir."],
        ['n’t', 'Bake for 20 minutes until golden, but don’t stir.'],
    ];

    it('has a row for every entry of the list', () => {
        expect(sorted(new Set(negations.map(([word]) => word.replace('’', "'"))))).toEqual(
            sorted([...NEGATIONS, "n't"]),
        );
    });

    it.each(negations)('%s turns the line to none', (_word, line) => {
        expect(cueIn(line)).toBeUndefined();
    });

    it('is not fooled by a word that only contains one', () => {
        expect(cueIn('Bake for 20 minutes until golden, but notice the edges.')).toBe('golden');
        expect(cueIn('Bake for 20 minutes until golden, as the gift cools.')).toBe('golden');
    });
});

describe('the reading it is handed', () => {
    it('returns none for a per-repeat time', () => {
        expect(cueIn('Fry for 3 minutes per side until golden.')).toBeUndefined();
    });

    it('returns the exact offsets of the cue in the line given', () => {
        const line = '  Roast   for 40 minutes,  until the juices run clear.  ';
        const reading = readDuration(line);

        if (reading.kind !== 'one') {
            throw new Error('not one reading');
        }

        const span = readDonenessCue(line, reading);

        expect(span).toEqual({ start: line.indexOf('the juices'), end: line.indexOf('.  ') });
    });

    it('reads a time written in words and a range', () => {
        expect(cueIn('Bake for twenty minutes until golden.')).toBe('golden');
        expect(cueIn('Bake for 20 to 25 minutes until golden.')).toBe('golden');
    });
});

describe('rows that pin the shape of each rule (mutation survivors, plan R1-10)', () => {
    it('does not let a comma join two cue words', () => {
        expect(cueIn('Bake for 20 minutes until golden, crisp.')).toBe('golden');
    });

    it('matches an ender as a whole word, never inside another word', () => {
        expect(cueIn('Bake for 20 minutes until golden orange.')).toBeUndefined();
        expect(cueIn('Bake for 20 minutes until golden android.')).toBeUndefined();
    });

    it('joins cue words in capital letters too', () => {
        expect(cueIn('Bake for 20 minutes until GOLDEN and CRISP.')).toBe('GOLDEN and CRISP');
    });

    it('reads the second clause only when it directly follows the first', () => {
        expect(cueIn('Bake for 35 minutes until risen and then tray or until golden.')).toBeUndefined();
    });

    it('allows more than one space inside "or until"', () => {
        expect(cueIn('Bake for 35 minutes until risen or  until  golden.')).toBe('golden');
    });

    it('refuses a per-repeat reading even when the words after it would pass', () => {
        const line = 'Fry for 3 minutes until golden.';
        const reading = readDuration(line);

        if (reading.kind !== 'one') {
            throw new Error('not one reading');
        }

        expect(readDonenessCue(line, { ...reading, perRepeat: true })).toBeUndefined();
        expect(readDonenessCue(line, reading)).toEqual({ start: line.indexOf('golden'), end: line.indexOf('.') });
    });
});
