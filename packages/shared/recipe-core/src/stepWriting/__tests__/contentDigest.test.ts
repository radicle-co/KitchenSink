/**
 * The content digest: what changes it, what does not, and the exact bytes it hashes.
 */
import { createHash } from 'node:crypto';

import { describe, expect, expectTypeOf, it } from 'vitest';
import { z } from 'zod';

import type { IngredientQuantity } from '../../ingredientQuantity.js';
import type { HexDigest } from '../../resolution/verificationKey.js';
import { contentDigest, hasText, type DigestedContent, type DigestedIngredient } from '../contentDigest.js';
import { parseOutputLanguage, type OutputLanguage } from '../outputLanguage.js';

const sha256: HexDigest = (input) => createHash('sha256').update(input, 'utf8').digest('hex');

const language = (tag: string): OutputLanguage => {
    const parsed = parseOutputLanguage(tag);

    if (parsed === undefined) {
        throw new Error('not a language tag');
    }

    return parsed;
};

const exact = (value: number): IngredientQuantity => ({ kind: 'exact', value });

const makeLine = (overrides: Partial<DigestedIngredient> = {}): DigestedIngredient => ({
    quantity: exact(2),
    unit: 'cup',
    displayText: 'purée',
    foodLookupId: 'lookup-0',
    note: null,
    preparation: null,
    ...overrides,
});

const makeContent = (overrides: Partial<DigestedContent> = {}): DigestedContent => ({
    language: language('fr'),
    steps: ['Mélanger "doucement".', 'Cuire 25 min.'],
    ingredients: [makeLine()],
    ...overrides,
});

const digestOf = (overrides: Partial<DigestedContent> = {}): string => contentDigest(makeContent(overrides), sha256);
const digestOfStep = (step: string): string => digestOf({ steps: [step] });
const digestOfLine = (overrides: Partial<DigestedIngredient>): string =>
    digestOf({ ingredients: [makeLine(overrides)] });

/*
 * The golden rows. These bytes are permanent: a change to any of them is a new version of the form, not a new hash
 * here. Each hash was made outside this code, with `printf '%s' '<bytes>' | openssl dgst -sha256`. The bytes of the
 * first row are:
 *
 * {"v":1,"lang":"fr","steps":["Mélanger \"doucement\".","Cuire 25 min."],"ingredients":[{"quantity":2,
 * "quantityHigh":null,"unit":"cup","food":{"text":"purée"},"note":null,"preparation":null}]}
 *
 * (one line, with no space at the break). Each other row changes exactly what its name says.
 */
const goldenRows: readonly (readonly [string, Partial<DigestedContent>, string])[] = [
    ['the base recipe', {}, '6a8222e070295de40b19d19f5bc3bd2e3c9adcac1685165381af11d445bc84bf'],
    ['"lang":"es"', { language: language('es') }, '2fdd618da584ac97b948e78eb5958e9b5611377a965769da7cbc9dab5687c8f7'],
    [
        'the second step "Cuire 35 min."',
        { steps: ['Mélanger "doucement".', 'Cuire 35 min.'] },
        '075f1989d2d370a6d801b4c62610183d4517a685420cae673a530bbe416a08fc',
    ],
    [
        '"quantity":0.333',
        { ingredients: [makeLine({ quantity: exact(0.333) })] },
        '1a1c7e3e63ab6ae3e83f5e018294624f6c8d72375c1d8fdfd0fde7d9b7746e74',
    ],
    [
        '"quantity":null',
        { ingredients: [makeLine({ quantity: { kind: 'absent' } })] },
        '36a6aae80d04904a281699e90280d24076572cc8c8ded7dcb3c233e70f170812',
    ],
    [
        '"quantityHigh":3',
        { ingredients: [makeLine({ quantity: { kind: 'range', low: 2, high: 3 } })] },
        '1e839fc9bf678dd330f1da2f3c46ccf93a9318b8e18e311a71b4fc7e47e513cd',
    ],
    [
        '"unit":""',
        { ingredients: [makeLine({ unit: '' })] },
        'ca8e2a83aefc6422084d83ea28289d37a64eeb7c186aa620cf4227efc3425588',
    ],
    [
        '"food":{"id":"lookup-1"}',
        { ingredients: [makeLine({ displayText: null, foodLookupId: 'lookup-1' })] },
        'fbe3ceafff4231f3d594ac74f968c155cb279180aa0da04043a420c7fdfcb8f2',
    ],
    [
        '"note":"bio"',
        { ingredients: [makeLine({ note: 'bio' })] },
        '6784822db75b3d13e297737a3c757250d248bb422f2684de723d00d2706b68dc',
    ],
    [
        '"preparation":"tamisée"',
        { ingredients: [makeLine({ preparation: 'tamisée' })] },
        '81393637d385c266a7770751ad06e8456682c34f1c3eab4c1bcc7e62a541d3bc',
    ],
    [
        'a second line with the text "sel", after the first',
        { ingredients: [makeLine(), makeLine({ displayText: 'sel' })] },
        'b572d308787dde6e8dd7b2b56097f639dfae50e8075e544b066429c420725040',
    ],
];

describe('contentDigest golden rows', () => {
    it.each(goldenRows)('hashes %s to the value openssl gives', (_name, overrides, expected) => {
        expect(digestOf(overrides)).toBe(expected);
    });
});

describe('contentDigest ignores what a cook cannot have meant as a change', () => {
    it.each([
        ['spaces at the ends and in a run', ' Mix  the flour. '],
        ['a no-break space', 'Mix\u00a0the flour.'],
        ['a tab', 'Mix\tthe flour.'],
        ['a line break', 'Mix\r\nthe flour.'],
        ['U+0085', 'Mix\u0085the flour.'],
        ['U+2028', 'Mix\u2028the flour.'],
        ['U+202F', 'Mix\u202fthe flour.'],
        ['U+3000', 'Mix\u3000the flour.'],
    ])('reads %s as one space', (_name, step) => {
        expect(digestOfStep(step)).toBe(digestOfStep('Mix the flour.'));
    });

    it('drops an empty step', () => {
        expect(digestOf({ steps: ['Mix.', ' \u00a0 ', 'Bake.'] })).toBe(digestOf({ steps: ['Mix.', 'Bake.'] }));
    });

    it('keeps a step that holds only U+FEFF', () => {
        expect(digestOf({ steps: ['a', '\ufeff'] })).not.toBe(digestOf({ steps: ['a'] }));
    });

    it('reads the two ways to store "é" as one', () => {
        expect(digestOfStep('pure\u0301e')).toBe(digestOfStep('pur\u00e9e'));
    });

    it('tidies every text of an ingredient line', () => {
        const untidy = {
            unit: ' cup ',
            displayText: 'pure\u0301e\t',
            note: ' not\u00a0too  ripe ',
            preparation: '\nsifted',
        };
        const tidy = { unit: 'cup', displayText: 'pur\u00e9e', note: 'not too ripe', preparation: 'sifted' };

        expect(digestOfLine(untidy)).toBe(digestOfLine(tidy));
    });

    it('takes the fields of the input in any order', () => {
        const reordered: DigestedContent = {
            ingredients: [
                {
                    preparation: null,
                    note: null,
                    foodLookupId: 'lookup-0',
                    displayText: 'purée',
                    unit: 'cup',
                    quantity: exact(2),
                },
            ],
            steps: ['Mélanger "doucement".', 'Cuire 25 min.'],
            language: language('fr'),
        };

        expect(contentDigest(reordered, sha256)).toBe(digestOf());
    });

    it('takes no title, servings, section label or timer', () => {
        expectTypeOf<keyof DigestedContent>().toEqualTypeOf<'language' | 'steps' | 'ingredients'>();
        expectTypeOf<keyof DigestedIngredient>().toEqualTypeOf<
            'quantity' | 'unit' | 'displayText' | 'foodLookupId' | 'note' | 'preparation'
        >();
    });
});

describe('contentDigest sees every other change', () => {
    it.each([
        ['a number', 'Bake 25 min', 'Bake 35 min'],
        ['letter case', 'Flour', 'flour'],
        ['a fraction against its look-alike', '1½ cups', '11⁄2 cups'],
        ['a soft hyphen', 'flour', 'flo\u00adur'],
        ['U+FEFF', 'flour', 'flour\ufeff'],
    ])('sees %s', (_name, one, other) => {
        expect(digestOfStep(one)).not.toBe(digestOfStep(other));
        expect(digestOfLine({ displayText: one })).not.toBe(digestOfLine({ displayText: other }));
    });

    it('sees another order of the steps and of the ingredient lines', () => {
        const lines = [makeLine({ displayText: 'a' }), makeLine({ displayText: 'b' })];

        expect(digestOf({ steps: ['a', 'b'] })).not.toBe(digestOf({ steps: ['b', 'a'] }));
        expect(digestOf({ ingredients: lines })).not.toBe(digestOf({ ingredients: [...lines].reverse() }));
    });

    it('counts a step and an ingredient line that stand there twice', () => {
        const line = makeLine({ displayText: 'sel' });

        expect(digestOf({ steps: ['Stir.', 'Bake.', 'Stir.'] })).not.toBe(digestOf({ steps: ['Stir.', 'Bake.'] }));
        expect(digestOf({ ingredients: [line, makeLine(), line] })).not.toBe(
            digestOf({ ingredients: [line, makeLine()] }),
        );
    });

    it('sees another language', () => {
        expect(digestOf({ language: language('es') })).not.toBe(digestOf({ language: language('pt') }));
    });

    it.each<readonly [string, Partial<DigestedIngredient>, Partial<DigestedIngredient>]>([
        ['another amount', { quantity: exact(2) }, { quantity: exact(3) }],
        ['another unit', { unit: 'cup' }, { unit: 'tbsp' }],
        ['another note', { note: 'ripe' }, { note: 'green' }],
        ['another preparation', { preparation: 'sifted' }, { preparation: 'packed' }],
        ['a note that moved to preparation', { note: 'sifted' }, { preparation: 'sifted' }],
        // A line with no text of its own: a new id for the same food is a change too. A known limit.
        [
            'another food of a line with no text',
            { displayText: null, foodLookupId: 'butter' },
            { displayText: null, foodLookupId: 'margarine' },
        ],
        ['a text that looks like an id', { displayText: '6f1' }, { displayText: null, foodLookupId: '6f1' }],
    ])('sees %s', (_name, one, other) => {
        expect(digestOfLine(one)).not.toBe(digestOfLine(other));
    });

    it('never moves a text between the lists, or joins two into one', () => {
        const bare = (displayText: string): DigestedIngredient =>
            makeLine({ quantity: { kind: 'absent' }, unit: '', displayText });
        const digests = [
            digestOf({ steps: ['a', 'b'], ingredients: [] }),
            digestOf({ steps: ['a'], ingredients: [bare('b')] }),
            digestOf({ steps: ['a b'], ingredients: [] }),
            digestOf({ steps: ['a","b'], ingredients: [] }),
            digestOf({ ingredients: [bare('a'), bare('b')] }),
            digestOf({ ingredients: [bare('a b')] }),
        ];

        expect(new Set(digests).size).toBe(digests.length);
    });

    it('counts a line that has nothing but its food', () => {
        const line = makeLine({ quantity: { kind: 'absent' }, unit: '', displayText: null });

        expect(digestOf({ ingredients: [line] })).not.toBe(digestOf({ ingredients: [] }));
    });
});

describe('contentDigest reads a line one way', () => {
    it('keeps the text and not the food behind it', () => {
        expect(digestOfLine({ foodLookupId: 'butter' })).toBe(digestOfLine({ foodLookupId: 'margarine' }));
    });

    it('falls to the food when the text holds only a no-break space', () => {
        expect(digestOfLine({ displayText: '\u00a0' })).toBe(digestOfLine({ displayText: null }));
    });

    it.each(['note', 'preparation'] as const)('reads an empty %s as none', (field) => {
        const none = digestOfLine({ [field]: null });

        expect(digestOfLine({ [field]: '' })).toBe(none);
        expect(digestOfLine({ [field]: ' ' })).toBe(none);
    });
});

describe('contentDigest amounts', () => {
    it('reads the number of a column text as the number', () => {
        expect(digestOfLine({ quantity: exact(Number('2.000')) })).toBe(digestOfLine({ quantity: exact(2) }));
    });

    it('takes no text as an amount', () => {
        expectTypeOf<{ kind: 'exact'; value: string }>().not.toExtend<DigestedIngredient['quantity']>();
    });

    it.each([0.001, 0.333, 9999999.999])('keeps every digit of %d', (value) => {
        let hashed = '';

        contentDigest(makeContent({ ingredients: [makeLine({ quantity: exact(value) })] }), (input) => {
            hashed = input;

            return sha256(input);
        });

        expect(hashed).toContain(`"quantity":${value.toString()},`);
    });

    // A fourth decimal cannot come from a saved row, and two forms of one amount would be two digests.
    it.each<readonly [string, IngredientQuantity, string]>([
        ['NaN', exact(Number.NaN), 'quantity'],
        ['Infinity', exact(Number.POSITIVE_INFINITY), 'quantity'],
        ['a third', exact(1 / 3), 'quantity'],
        ['a fourth decimal', exact(0.1234), 'quantity'],
        ['a half of a thousandth', exact(2.0005), 'quantity'],
        ['a sum with a binary rest', exact(0.1 + 0.2), 'quantity'],
        ['a third as the low end', { kind: 'range', low: 1 / 3, high: 2 }, 'quantity'],
        ['a third as the high end', { kind: 'range', low: 2, high: 7 / 3 }, 'quantityHigh'],
    ])('refuses %s and names the field without the amount', (_name, quantity, field) => {
        expect(() => digestOfLine({ quantity })).toThrow(RangeError);
        expect(() => digestOfLine({ quantity })).toThrow(
            new RangeError(`${field} must be a finite number with no more than three decimals`),
        );
    });
});

describe('contentDigest hash function', () => {
    it.each([
        ['nothing', ''],
        ['upper case', 'A'.repeat(64)],
        ['63 digits', 'a'.repeat(63)],
        ['128 digits', 'a'.repeat(128)],
    ])('refuses one that answers %s', (_name, answer) => {
        expect(() => contentDigest(makeContent(), () => answer)).toThrow(z.ZodError);
    });
});

describe('hasText', () => {
    it.each(['', ' ', '\u00a0', '\u0085\t\n'])('is false for white space only (%j)', (line) => {
        expect(hasText(line)).toBe(false);
    });

    // A zero-width space stays in the digest, so a line that holds one has text.
    it.each(['a', '\u200b'])('is true for %j', (line) => {
        expect(hasText(line)).toBe(true);
    });
});
