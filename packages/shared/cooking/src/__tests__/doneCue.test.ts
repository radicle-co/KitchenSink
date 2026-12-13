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
    SUBJECT_VERBS,
    LINE_START_CONNECTORS,
    RELATIVE_PRONOUNS,
    SUBORDINATORS,
    TIME_APPROXIMATIONS,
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
const sorted = (entries: Iterable<string>): readonly string[] => [...entries].sort((a, b) => a.localeCompare(b));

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
        'thickened',
        'firm',
        'puffed',
        'al dente',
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
        'to the touch',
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
    const verbs = ['reaches', 'reach', 'reads', 'read'];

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
        ['until', 'Bake for 20 minutes until risen until golden.'],
        ['till', 'Bake for 20 minutes until risen till golden.'],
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
        ['cannot', 'Bake for 20 minutes until golden, but you cannot stir.'],
        ['unless', 'Bake for 20 minutes until golden unless it browns.'],
        ['no longer', 'Bake for 20 minutes until golden, when it is no longer pink.'],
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

describe('an "and" joins cue words only after a cue word (qse round 1)', () => {
    it('quotes the first cue when "and" follows a cue and a non-cue clause', () => {
        expect(cueIn('Bake for 20 minutes until the juices run clear and golden.')).toBe('the juices run clear');
        expect(cueIn('Whisk for 5 minutes until stiff peaks form and golden.')).toBe('stiff peaks form');
    });
});

describe('the stretch between "until" and the cue (R4-1)', () => {
    it.each([
        'Cook for 2 minutes until the oil is hot enough to fry the onions until golden.',
        'Cook for 5 minutes until the pan is hot to fry the eggs until set.',
        'Bake for 10 minutes until the pastry is dry so the custard can set.',
        'Cook the onions for 5 minutes until soft enough to keep the garlic from turning brown.',
        'Bake for 15 minutes until puffed to keep the pastry crisp.',
        'Chill for 2 hours until firm enough to slice so the jelly is set.',
    ])("gives none for a later action's cue: %s", (line) => {
        expect(cueIn(line)).toBeUndefined();
    });

    const verbs = ['is', 'are', 'turns', 'turn', 'looks', 'look', 'becomes', 'become'];

    it('has a row for every subject verb of the list', () => {
        expect(sorted(verbs)).toEqual(sorted(SUBJECT_VERBS));
    });

    it.each(verbs)('allows "it %s" and "the crust %s" before the cue', (verb) => {
        expect(cueIn(`Bake for 20 minutes until it ${verb} golden.`)).toBe('golden');
        expect(cueIn(`Bake for 20 minutes until they ${verb} golden.`)).toBe('golden');
        expect(cueIn(`Bake for 20 minutes until the crust ${verb} golden.`)).toBe('golden');
        expect(cueIn(`Bake for 20 minutes until its crust ${verb} golden.`)).toBe('golden');
        expect(cueIn(`Bake for 20 minutes until their skins ${verb} golden.`)).toBe('golden');
    });

    it('allows only one word between the article and the verb', () => {
        expect(cueIn('Bake for 20 minutes until the top of the pie is golden.')).toBeUndefined();
    });

    it('allows no other subject', () => {
        expect(cueIn('Bake for 20 minutes until you are golden.')).toBeUndefined();
        expect(cueIn('Bake for 20 minutes until a crust is golden.')).toBeUndefined();
    });

    it('ends the clause at a second until or till', () => {
        expect(cueIn('Bake for 20 minutes until golden until set.')).toBe('golden');
        expect(cueIn('Bake for 20 minutes until golden till set.')).toBe('golden');
    });
});

describe('more negations (R4-3)', () => {
    it('does not read "no" alone as "no longer"', () => {
        expect(cueIn('Bake for 20 minutes until golden, no peeking.')).toBe('golden');
    });
});

describe('the one temperature pattern', () => {
    it.each(['74 °C', '74°F', '74C', '165 degrees', '165 degrees F', '74.5 °C'])('reads the reading "%s"', (value) => {
        expect(cueIn(`Roast for 1 hour until it reaches ${value}.`)).toBe(`it reaches ${value}`);
    });

    it('reads a setting written as "350 degrees F" and "180C" between the time and until', () => {
        expect(cueIn('Bake for 25 minutes at 350 degrees F until golden.')).toBe('golden');
        expect(cueIn('Bake for 25 minutes at 180C until golden.')).toBe('golden');
    });
});

describe('thermometer subjects (R4-5) and repeat phrases (R4-6)', () => {
    it.each([
        ['Heat the oil for 5 minutes, until it reaches 180 °C.', 'it reaches 180 °C'],
        ['Heat the oil for 5 minutes, until the oil reaches 180 °C.', 'the oil reaches 180 °C'],
        ['Heat the oil for 5 minutes, until it reads 74 °C.', 'it reads 74 °C'],
        ['Heat the oil for 5 minutes, until they reach 74 °C.', 'they reach 74 °C'],
    ])('reads %s', (line, cue) => {
        expect(cueIn(line)).toBe(cue);
    });

    it('gives none for a longer subject', () => {
        expect(cueIn('Heat the oil for 5 minutes, until the oil in the pan reaches 180 °C.')).toBeUndefined();
    });

    it.each(['Cook each side for 3 minutes until golden.', 'Fry in batches for 3 minutes until golden.'])(
        'reads the cue of "%s"',
        (line) => {
            expect(cueIn(line)).toBe('golden');
        },
    );
});

describe('traps the second labeller named', () => {
    it.each([
        'Simmer for 10 minutes until the sauce reaches the rim.',
        'Simmer for 10 minutes until the water reaches a boil.',
        'Whisk the yolks for 3 minutes until pale.',
        'Beat for 4 minutes until light and fluffy.',
        'Mix for 2 minutes until dark.',
        'Stir for 2 minutes until just combined.',
    ])('gives none for %s', (line) => {
        expect(cueIn(line)).toBeUndefined();
    });

    it.each([
        ['Bake for 20 minutes until pale golden.', 'pale golden'],
        ['Bake for 20 minutes until dark brown.', 'dark brown'],
        ['Bake for 20 minutes until just set.', 'just set'],
    ])('keeps a modifier that stands before a cue word: %s', (line, cue) => {
        expect(cueIn(line)).toBe(cue);
    });
});

describe('the cues added after the numbers gate (P71)', () => {
    it.each([
        ['Simmer for 20 minutes until thickened.', 'thickened'],
        ['Freeze for 3 hours until firm.', 'firm'],
        ['Freeze for 3 hours until firm to the touch.', 'firm'],
        ['Bake for 15 minutes until puffed.', 'puffed'],
        ['Bake for 15 minutes until puffed and golden.', 'puffed and golden'],
        ['Cook the pasta for 9 minutes until al dente.', 'al dente'],
        ['Beat for 4 minutes until stiff peaks form.', 'stiff peaks form'],
        ['Beat for 4 minutes until stiff peaks hold.', 'stiff peaks hold'],
        ['Cook for 5 minutes until soft peaks form.', 'soft peaks form'],
        ['Knead for 10 minutes until the dough is elastic.', 'the dough is elastic'],
        ['Knead for 10 minutes until it becomes elastic.', 'it becomes elastic'],
    ])('reads %s', (line, cue) => {
        expect(cueIn(line)).toBe(cue);
    });

    it.each([
        'Whisk for 3 minutes until thick.',
        'Beat for 4 minutes until peaks form.',
        'Beat for 4 minutes until stiff.',
        'Knead for 10 minutes until elastic.',
        'Chill for 2 hours until firm enough to slice so the jelly is set.',
        'Bake for 10 minutes until puffed to keep the pastry crisp.',
    ])('gives none for %s', (line) => {
        expect(cueIn(line)).toBeUndefined();
    });
});

describe('the words directly before the time (R4-10, an allow-list)', () => {
    it.each([
        'Bake, covered, for the first 20 minutes, until golden.',
        'Cook, turning at the end of the first 3 minutes, until golden on both sides.',
        'Fry, flipping once following the first 3 minutes, until golden on both sides.',
        'Grill, turning once by 3 minutes, until golden on both sides.',
        'Stir every other 5 minutes until golden.',
        'Fry, turning once after the first 3 minutes, until golden on both sides.',
        'Cook, turning after just 4 minutes, until golden on both sides.',
        'Grill, flipping after nearly 4 minutes, until golden on both sides.',
        'Cook, turning after about another 4 minutes, until golden on both sides.',
        'Stir every 5 minutes until golden.',
        'Cook, turning after 4 minutes, until golden.',
        'Cook, turning following 3 minutes, until golden on both sides.',
        'Then turn after 3 minutes until golden.',
        'And then bake 25 minutes until golden.',
        'Bake for the first 10 minutes until golden.',
        'Bake for the next 10 minutes until golden.',
        'Bake after brushing with egg for 20 minutes until golden.',
    ])('gives none for %s', (line) => {
        expect(cueIn(line)).toBeUndefined();
    });

    it.each([
        ['Roast the chicken for 1 hour until the juices run clear.', 'the juices run clear'],
        ['Bake, covered, for 20 minutes until golden.', 'golden'],
        ['Bake 25 minutes, until golden.', 'golden'],
        ['Bake for about 25 minutes until golden.', 'golden'],
        ['Rest for at least 10 minutes until set.', 'set'],
        ['After adding the cheese, bake for 20 minutes until golden.', 'golden'],
        ['Cook each side for 3 minutes until golden.', 'golden'],
        ['Bake at 180 °C for 20 minutes until golden.', 'golden'],
        ['Bake for an hour until golden.', 'golden'],
        ['Simmer for half an hour until thickened.', 'thickened'],
        ['Then bake 25 minutes until golden.', 'golden'],
        ['Now bake 25 minutes until golden.', 'golden'],
        ['Bake, uncovered, for the last 10 minutes until golden.', 'golden'],
        ['Simmer for the remaining 10 minutes until thickened.', 'thickened'],
        ['Add the peas for the last 5 minutes until tender.', 'tender'],
        ['Turn and cook for another 3 minutes until golden.', 'golden'],
    ])('reads %s', (line, cue) => {
        expect(cueIn(line)).toBe(cue);
    });

    const approximations = [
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

    it('has a row for every approximation and connector of the lists', () => {
        expect(sorted(approximations)).toEqual(sorted(TIME_APPROXIMATIONS));
        expect(sorted(['then', 'and', 'now'])).toEqual(sorted(LINE_START_CONNECTORS));
    });

    it.each(approximations)('allows the approximation "for %s" before the time', (phrase) => {
        expect(cueIn(`Bake for ${phrase} 20 minutes until golden.`)).toBe('golden');
    });

    it.each(['then', 'and', 'now'])('allows "%s" before the one line-start word', (word) => {
        expect(cueIn(`${word} bake 25 minutes until golden.`)).toBe('golden');
    });

    it('gives none for two connectors, and for a comma after the connector', () => {
        expect(cueIn('And then bake 25 minutes until golden.')).toBeUndefined();
        expect(cueIn('Now, bake 25 minutes until golden.')).toBeUndefined();
    });

    it('reads the left of the time in capital letters', () => {
        expect(cueIn('THEN BAKE 25 minutes until golden.')).toBe('golden');
        expect(cueIn('BAKE FOR ABOUT 25 minutes until golden.')).toBe('golden');
        expect(cueIn('TURN WHEN IT HAS FRIED FOR 3 minutes, until golden.')).toBeUndefined();
    });

    it('quotes it: known leak, one non-verb word at the line start', () => {
        expect(cueIn('Every 5 minutes until golden.')).toBe('golden');
    });
});

describe('a marker before the time (RT11, RT12)', () => {
    const subordinators = [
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
    const relatives = ['which', 'that', 'who', 'whose', 'where'];

    it('has a row for every marker of the lists', () => {
        expect(sorted(subordinators)).toEqual(sorted(SUBORDINATORS));
        expect(sorted(relatives)).toEqual(sorted(RELATIVE_PRONOUNS));
    });

    it.each([...subordinators, ...relatives])('gives none with "%s" before the time', (word) => {
        expect(cueIn(`Flip ${word} it has cooked for 3 minutes until golden on both sides.`)).toBeUndefined();
    });

    it.each([
        'Turn the fish after cooking for 4 minutes, until golden on both sides.',
        "Turn the fish that's cooked for 4 minutes, until golden on both sides.",
        'Turn the fish that’s cooked for 4 minutes, until golden on both sides.',
        "Turn the fish that'll cook for 4 minutes, until golden on both sides.",
        "Turn the cook who's fried for 4 minutes, until golden on both sides.",
        'Turn the cook who’s fried for 4 minutes, until golden on both sides.',
        "That's cooked for 4 minutes until golden.",
        'Flip once it has cooked for 3 minutes, until golden on both sides.',
        'Turn when it has fried for 3 minutes, until golden.',
        'Turn the fish, which has cooked for 4 minutes, until golden on both sides.',
        'Bake the loaf that has proved for 1 hour until golden.',
        'Turn the fish, cooked for 4 minutes, until golden on both sides.',
        'Flip as the edges set for 3 minutes, until golden.',
        'And 5 minutes until golden.',
        'Turn the fish after it has cooked, covered, for 4 minutes until golden.',
        'Turn the fish after it has cooked; covered for 4 minutes until golden.',
        'Turn the fish after it has cooked: covered for 4 minutes until golden.',
        'Bake once it browns, then; cook for 20 minutes until golden.',
        'When the oven is hot, add the fish that marinated for 2 hours until golden.',
        'When the oven is hot, then, fry for 2 minutes, until golden.',
        'Cover the pot as it simmers for 20 minutes until thickened.',
        'Grill, turning once, for 8 minutes until golden.',
        'Turning once, cook for 8 minutes until golden.',
        'Bake, uncovered, for the last 10 minutes, until golden.',
        'Bake, covered, for 25 minutes at 200 °C, until golden.',
        'Bake, covered, for 20 minutes, until golden.',
        'Make sure that it bakes for 20 minutes until golden.',
        'Heat until it sizzles, then fry for 2 minutes until golden.',
        'Bake once it browns; cook for 20 minutes until golden.',
        'Bake once it browns: cook for 20 minutes until golden.',
        'Bake, once it browns, for 20 minutes until golden.',
    ])('gives none for %s', (line) => {
        expect(cueIn(line)).toBeUndefined();
    });

    it.each([
        ['After adding the cheese, bake for 20 minutes until golden.', 'golden'],
        ['After adding the cheese; bake for 20 minutes until golden.', 'golden'],
        ['After adding the cheese: bake for 20 minutes until golden.', 'golden'],
        ['While the pasta cooks, fry the bacon for 5 minutes until crisp.', 'crisp'],
        ['Season the chicken, then roast for 1 hour, until the juices run clear.', 'the juices run clear'],
        ['Bake, covered, for 20 minutes until golden.', 'golden'],
        ['Bake for 20 minutes, until golden.', 'golden'],
        ['Season the chicken, THEN roast for 1 hour, until the juices run clear.', 'the juices run clear'],
        ["'Til the oven is hot, bake for 20 minutes until golden.", 'golden'],
        ['\u2018Til the oven is hot, bake for 20 minutes until golden.', 'golden'],
        ['\u2019Til the oven is hot, bake for 20 minutes until golden.', 'golden'],
        ['\u02BCTil the oven is hot, bake for 20 minutes until golden.', 'golden'],
    ])('reads %s', (line, cue) => {
        expect(cueIn(line)).toBe(cue);
    });

    it.each([
        'After adding the cheese, then, bake for 20 minutes until golden.',
        'After adding the cheese, once it melts, bake for 20 minutes until golden.',
        'After adding the cheese, bake for 20 minutes, until golden.',
    ])('gives none when the line-start marker is not alone with one separator: %s', (line) => {
        expect(cueIn(line)).toBeUndefined();
    });

    it.each(["'til", '\u2018til', '\u2019til', '\u02BCtil', 'til'])('gives none after the spelling "%s"', (word) => {
        expect(cueIn(`Flip ${word} it has cooked for 3 minutes until golden on both sides.`)).toBeUndefined();
    });

    it('gives none for "upon cooking"', () => {
        expect(cueIn('Flip upon cooking for 3 minutes until golden on both sides.')).toBeUndefined();
    });

    it.each(['then', 'and', 'now'])('never takes "%s" as the one line-start word', (word) => {
        expect(cueIn(`${word} 5 minutes until golden.`)).toBeUndefined();
    });

    it('quotes it: known leak, a reduced relative after a plain noun, with no comma before the time', () => {
        expect(cueIn('Turn the fish cooked for 4 minutes, until golden.')).toBe('golden');
    });

    it('quotes it: known leak, a reduced relative after a second noun phrase', () => {
        expect(cueIn('Season the fish, and the chicken cooked for 4 minutes, until golden.')).toBe('golden');
    });

    it('quotes it: known leak, a connector then one non-verb word at the line start', () => {
        expect(cueIn('Then every 5 minutes until golden.')).toBe('golden');
    });
});
