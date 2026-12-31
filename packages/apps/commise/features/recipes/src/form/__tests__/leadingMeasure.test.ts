/**
 * Unit tests for the add field's leading-measure reader (`form/leadingMeasure.ts`; blueprint A1, build spec §7.5.3).
 *
 * The table is the reader's specification: what the cook types in front of the food search, and what the row is then
 * committed with. Each row states one rule, so a broken rule fails by name:
 *
 * - the amount: a number, a mixed number, an ASCII or unicode fraction, a non-ASCII decimal digit, or a range joined by
 *   `-`, `–`, `—` or `to`;
 * - the KNOWN unit: the next one or two tokens, case preserved, known when recipe-core's `classifyUnit` knows it, stored
 *   as `normalizeUnit` spells it;
 * - the preparation: what follows the first comma that is not inside a number;
 * - the search: everything else, and the whole text when no amount leads it.
 */
import { ABSENT_QUANTITY, type IngredientQuantity } from '@kitchensink/recipe-core';
import { describe, expect, it } from 'vitest';

import {
    readAmountField,
    readLeadingMeasure,
    statedUnitOf,
    type AmountFieldReading,
    type LeadingMeasureReading,
} from '../leadingMeasure.js';

const exact = (value: number): IngredientQuantity => ({ kind: 'exact', value });
const range = (low: number, high: number): IngredientQuantity => ({ kind: 'range', low, high });

/** One row of the table: what is typed, and the reading it must produce. */
interface Case {
    readonly typed: string;
    readonly reading: LeadingMeasureReading;
    readonly why: string;
}

const CASES: readonly Case[] = [
    {
        typed: '2 tbsp olive oil, for frying',
        reading: {
            quantity: exact(2),
            unit: 'tablespoon',
            search: 'olive oil',
            preparation: 'for frying',
            measureText: '2 tbsp',
        },
        why: 'the spec example: amount, known unit, search, and the preparation after the comma',
    },
    {
        typed: 'salt',
        reading: { quantity: ABSENT_QUANTITY, unit: '', search: 'salt', preparation: '', measureText: '' },
        why: 'no measure: the whole text is the search, and the row has no amount',
    },
    {
        typed: '2 eggs',
        reading: { quantity: exact(2), unit: '', search: 'eggs', preparation: '', measureText: '2' },
        why: 'a count with no unit: `eggs` is a food, not a unit',
    },
    {
        typed: '1 large onion',
        reading: { quantity: exact(1), unit: 'large', search: 'onion', preparation: '', measureText: '1 large' },
        why: 'a size word after an amount is the stated unit (owner ruling 2026-08-26, D21)',
    },
    {
        typed: '2 extra large eggs',
        reading: {
            quantity: exact(2),
            unit: 'extra large',
            search: 'eggs',
            preparation: '',
            measureText: '2 extra large',
        },
        why: 'a two-word size word is one unit',
    },
    {
        typed: '1 medium red onion, diced',
        reading: {
            quantity: exact(1),
            unit: 'medium',
            search: 'red onion',
            preparation: 'diced',
            measureText: '1 medium',
        },
        why: 'a size word, then the food, then the preparation; `red` is no size',
    },
    {
        typed: 'large onion',
        reading: { quantity: ABSENT_QUANTITY, unit: '', search: 'large onion', preparation: '', measureText: '' },
        why: 'a size word only counts after an amount',
    },
    {
        typed: '1 1/2 cups flour',
        reading: { quantity: exact(1.5), unit: 'cup', search: 'flour', preparation: '', measureText: '1 1/2 cups' },
        why: 'a mixed number over two tokens',
    },
    {
        typed: '1-1/2 cups flour',
        reading: { quantity: exact(1.5), unit: 'cup', search: 'flour', preparation: '', measureText: '1-1/2 cups' },
        why: 'the hyphenated mixed number reads as one amount, not the range 1 to 0.5',
    },
    {
        typed: '½ cup milk',
        reading: { quantity: exact(0.5), unit: 'cup', search: 'milk', preparation: '', measureText: '½ cup' },
        why: 'a unicode vulgar fraction',
    },
    {
        typed: '1½ cups milk',
        reading: { quantity: exact(1.5), unit: 'cup', search: 'milk', preparation: '', measureText: '1½ cups' },
        why: 'a whole number glued to a vulgar fraction',
    },
    {
        typed: '٣ cups rice',
        reading: { quantity: exact(3), unit: 'cup', search: 'rice', preparation: '', measureText: '٣ cups' },
        why: 'a non-ASCII decimal digit (`\\p{Nd}`): the case the Hermes precondition is about',
    },
    {
        typed: '2–2.5 kg lamb shoulder, bone-in',
        reading: {
            quantity: range(2, 2.5),
            unit: 'kg',
            search: 'lamb shoulder',
            preparation: 'bone-in',
            measureText: '2–2.5 kg',
        },
        why: 'a range joined by an en dash inside one token',
    },
    {
        typed: '2-3 cloves garlic',
        reading: { quantity: range(2, 3), unit: 'clove', search: 'garlic', preparation: '', measureText: '2-3 cloves' },
        why: 'a range joined by a hyphen inside one token',
    },
    {
        typed: '2 to 3 cups stock',
        reading: { quantity: range(2, 3), unit: 'cup', search: 'stock', preparation: '', measureText: '2 to 3 cups' },
        why: 'a range joined by the word `to`',
    },
    {
        typed: '2 — 3 tsp sugar',
        reading: {
            quantity: range(2, 3),
            unit: 'teaspoon',
            search: 'sugar',
            preparation: '',
            measureText: '2 — 3 tsp',
        },
        why: 'a range joined by a spaced em dash',
    },
    {
        typed: '3 to 2 cups stock',
        reading: { quantity: range(2, 3), unit: 'cup', search: 'stock', preparation: '', measureText: '3 to 2 cups' },
        why: 'an inverted range is swapped, the owner’s rule for the draft’s bounds (2026-09-12)',
    },
    {
        typed: '2 T sugar',
        reading: { quantity: exact(2), unit: 'tablespoon', search: 'sugar', preparation: '', measureText: '2 T' },
        why: 'case preserved: capital T is a tablespoon',
    },
    {
        typed: '2 t sugar',
        reading: { quantity: exact(2), unit: 'teaspoon', search: 'sugar', preparation: '', measureText: '2 t' },
        why: 'case preserved: lower-case t is a teaspoon',
    },
    {
        typed: '8 fl oz cream',
        reading: { quantity: exact(8), unit: 'fluid ounce', search: 'cream', preparation: '', measureText: '8 fl oz' },
        why: 'a two-token unit is read before a one-token one',
    },
    {
        typed: '200g butter, softened',
        reading: {
            quantity: exact(200),
            unit: 'g',
            search: 'butter',
            preparation: 'softened',
            measureText: '200g',
        },
        why: 'a known unit glued to its amount',
    },
    {
        typed: '7up',
        reading: { quantity: ABSENT_QUANTITY, unit: '', search: '7up', preparation: '', measureText: '' },
        why: 'letters glued to a number that are not a known unit are a name, not a measure',
    },
    {
        typed: '2 cups of flour',
        reading: { quantity: exact(2), unit: 'cup', search: 'flour', preparation: '', measureText: '2 cups' },
        why: 'the `of` after a unit is dropped, so the food search is not asked for "of flour"',
    },
    {
        typed: '1,000 g flour',
        reading: { quantity: exact(1000), unit: 'g', search: 'flour', preparation: '', measureText: '1,000 g' },
        why: 'a comma between two digits is part of the number, not the preparation’s separator',
    },
    {
        typed: '2 pinch salt, to taste, divided',
        reading: {
            quantity: exact(2),
            unit: 'pinch',
            search: 'salt',
            preparation: 'to taste, divided',
            measureText: '2 pinch',
        },
        why: 'only the FIRST comma separates: the rest of the text is the preparation',
    },
    {
        typed: '0 cups flour',
        reading: { quantity: ABSENT_QUANTITY, unit: '', search: '0 cups flour', preparation: '', measureText: '' },
        why: 'zero is not an amount the wire accepts (statedQuantity), so nothing is read as a measure',
    },
    {
        typed: '   2   tbsp    olive   oil   ',
        reading: {
            quantity: exact(2),
            unit: 'tablespoon',
            search: 'olive oil',
            preparation: '',
            measureText: '2 tbsp',
        },
        why: 'runs of whitespace collapse',
    },
    {
        typed: '',
        reading: { quantity: ABSENT_QUANTITY, unit: '', search: '', preparation: '', measureText: '' },
        why: 'an empty field reads as nothing',
    },
    {
        typed: '2 cups',
        reading: { quantity: exact(2), unit: 'cup', search: '', preparation: '', measureText: '2 cups' },
        why: 'a measure with no food yet: the search is empty until the cook types it',
    },
    {
        typed: 'II cups flour',
        reading: { quantity: ABSENT_QUANTITY, unit: '', search: 'II cups flour', preparation: '', measureText: '' },
        why: 'roman numerals are not read as amounts (numeric-quantity’s option stays off)',
    },
];

/**
 * The comma's two meanings inside an amount, as a fixture table over SHAPES (finding 10 of the 2026-10-09 review: `1,5 kg
 * flour` read as 15 kg). A comma followed by one or two digits is a decimal point; only `\d{1,3}(,\d{3})+` groups
 * thousands. Every other comma inside digits is ambiguous, and an ambiguous amount is not read at all: a wrong number is
 * the one thing the reader must never produce (owner, "cooking is an art"), while an unread one leaves the cook's text in
 * the search where they can see it.
 */
const COMMA_SHAPES: readonly Case[] = [
    {
        typed: '1,5 kg flour',
        reading: { quantity: exact(1.5), unit: 'kg', search: 'flour', preparation: '', measureText: '1,5 kg' },
        why: 'one digit after the comma: a decimal point',
    },
    {
        typed: '12,5 g salt',
        reading: { quantity: exact(12.5), unit: 'g', search: 'salt', preparation: '', measureText: '12,5 g' },
        why: 'one digit after the comma, two before: a decimal point',
    },
    {
        typed: '1,50 kg flour',
        reading: { quantity: exact(1.5), unit: 'kg', search: 'flour', preparation: '', measureText: '1,50 kg' },
        why: 'two digits after the comma: a decimal point',
    },
    {
        typed: '1,000 g flour',
        reading: { quantity: exact(1000), unit: 'g', search: 'flour', preparation: '', measureText: '1,000 g' },
        why: 'three digits after the comma: thousands',
    },
    {
        typed: '12,345 g flour',
        reading: { quantity: exact(12345), unit: 'g', search: 'flour', preparation: '', measureText: '12,345 g' },
        why: 'two digits, then a group of three: thousands',
    },
    {
        typed: '1,000,000 g flour',
        reading: {
            quantity: exact(1000000),
            unit: 'g',
            search: 'flour',
            preparation: '',
            measureText: '1,000,000 g',
        },
        why: 'every group of three: thousands',
    },
    {
        typed: '1,5000 g flour',
        reading: { quantity: ABSENT_QUANTITY, unit: '', search: '1,5000 g flour', preparation: '', measureText: '' },
        why: 'four digits after the comma is neither shape: ambiguous, so no amount is read',
    },
    {
        typed: '1,5 kg flour, sifted',
        reading: { quantity: exact(1.5), unit: 'kg', search: 'flour', preparation: 'sifted', measureText: '1,5 kg' },
        why: 'the decimal comma is inside the number; the preparation starts at the second comma',
    },
    {
        typed: '2, 3 eggs',
        reading: { quantity: exact(2), unit: '', search: '', preparation: '3 eggs', measureText: '2' },
        why: 'a comma followed by a space is the preparation’s separator, never part of the number',
    },
];

/**
 * E15 (the walk, 2026-10-13): "3 garlic cloves" stored amount 3, no unit, and the food, so the cook's "cloves" vanished.
 * The reader reads a unit only right after the amount, so a COUNT unit the cook put after the food is lifted into the
 * unit, from a closed list, and never when it is the spice ("2 whole cloves").
 */
const TRAILING_COUNT_UNITS: readonly Case[] = [
    {
        typed: '3 garlic cloves',
        reading: { quantity: exact(3), unit: 'clove', search: 'garlic', preparation: '', measureText: '3 cloves' },
        why: 'a count unit after the food is the unit, and the food search loses it',
    },
    {
        typed: '1 garlic clove',
        reading: { quantity: exact(1), unit: 'clove', search: 'garlic', preparation: '', measureText: '1 clove' },
        why: 'the singular lifts too',
    },
    {
        typed: '4 bread slices, toasted',
        reading: {
            quantity: exact(4),
            unit: 'slice',
            search: 'bread',
            preparation: 'toasted',
            measureText: '4 slices',
        },
        why: 'slice is on the list, and the preparation after the comma is unchanged',
    },
    {
        typed: '2 cinnamon sticks',
        reading: { quantity: exact(2), unit: 'stick', search: 'cinnamon', preparation: '', measureText: '2 sticks' },
        why: 'stick is on the list',
    },
    {
        typed: '2 whole cloves',
        reading: { quantity: exact(2), unit: '', search: 'whole cloves', preparation: '', measureText: '2' },
        why: '⛔ the spice: `whole` before `cloves` keeps it a food search',
    },
    {
        typed: '2 ground cloves',
        reading: { quantity: exact(2), unit: '', search: 'ground cloves', preparation: '', measureText: '2' },
        why: '⛔ the spice again: `ground` before `cloves`',
    },
    {
        typed: '3 cloves garlic',
        reading: { quantity: exact(3), unit: 'clove', search: 'garlic', preparation: '', measureText: '3 cloves' },
        why: 'the unit in its usual place is unchanged',
    },
    {
        typed: '3 cloves',
        reading: { quantity: exact(3), unit: 'clove', search: '', preparation: '', measureText: '3 cloves' },
        why: 'the count unit as the whole search is the unit in its usual place, unchanged',
    },
    {
        typed: 'garlic cloves',
        reading: { quantity: ABSENT_QUANTITY, unit: '', search: 'garlic cloves', preparation: '', measureText: '' },
        why: 'with no amount nothing is lifted: there is no measure to put the unit in',
    },
    {
        typed: '3 large garlic cloves',
        reading: {
            quantity: exact(3),
            unit: 'large',
            search: 'garlic cloves',
            preparation: '',
            measureText: '3 large',
        },
        why: 'a unit already read in its usual place is not displaced by a second one',
    },
    {
        typed: '2 eggs',
        reading: { quantity: exact(2), unit: '', search: 'eggs', preparation: '', measureText: '2' },
        why: 'a food that is not a count unit is untouched',
    },
];

describe('readLeadingMeasure — a count unit after the food (E15)', () => {
    it.each(TRAILING_COUNT_UNITS)('reads "$typed" — $why', ({ typed, reading }) => {
        expect(readLeadingMeasure(typed)).toEqual(reading);
    });
});

describe('readAmountField — a long run of dots or digits (CodeQL js/polynomial-redos, alert 483)', () => {
    // The comma-run pattern used to retry every position of a run with no comma in it: quadratic in the run.
    it.each([
        ['dots', '.'.repeat(50_000)],
        ['digits and dots', '1.'.repeat(25_000)],
    ])('reads a run of %s in linear time', (_name, typed) => {
        const started = performance.now();

        readAmountField(typed, 'en-US');
        expect(performance.now() - started).toBeLessThan(250);
    });
});

describe('readLeadingMeasure — the comma inside an amount', () => {
    it.each(COMMA_SHAPES)('reads "$typed" — $why', ({ typed, reading }) => {
        expect(readLeadingMeasure(typed)).toEqual(reading);
    });
});

describe('readLeadingMeasure', () => {
    it.each(CASES)('reads "$typed" — $why', ({ typed, reading }) => {
        expect(readLeadingMeasure(typed)).toEqual(reading);
    });

    it('never produces a quantity the wire refuses', () => {
        for (const { typed } of CASES) {
            const { quantity } = readLeadingMeasure(typed);

            if (quantity.kind === 'exact') {
                expect(quantity.value).toBeGreaterThan(0);
            }

            if (quantity.kind === 'range') {
                expect(quantity.low).toBeGreaterThan(0);
                expect(quantity.high).toBeGreaterThan(quantity.low);
            }
        }
    });
});

/**
 * The row editor's Amount field reads one bound with the add field's own amount rules (2026-10-09 review, High 3): it
 * used `Number(text)`, so "1/2", "½" and "1,5" stored no amount and the field emptied. The WHOLE text must be one amount:
 * a unit or a range in one bound's field is not one, and neither is zero or a negative (owner ruling 2026-09-12: "not a
 * number and not a valid amount should be treated the same"). A blank field states no amount, never zero (R40).
 */
describe('readAmountField', () => {
    const amount = (value: number, via: 'locale' | 'measure'): AmountFieldReading => ({ kind: 'amount', value, via });
    const BLANK: AmountFieldReading = { kind: 'blank' };
    const UNREADABLE: AmountFieldReading = { kind: 'unreadable' };

    it.each([
        { typed: '', reading: BLANK, why: 'an empty field states no amount' },
        { typed: '   ', reading: BLANK, why: 'whitespace states no amount' },
        { typed: '2', reading: amount(2, 'locale'), why: 'a whole number' },
        { typed: ' 2 ', reading: amount(2, 'locale'), why: 'padding is not part of the amount' },
        { typed: '1.5', reading: amount(1.5, 'locale'), why: 'a decimal point' },
        { typed: '1,5', reading: amount(1.5, 'locale'), why: 'a decimal comma' },
        { typed: '1.', reading: amount(1, 'locale'), why: 'a trailing decimal point, on the way to "1.5"' },
        { typed: '1,', reading: amount(1, 'locale'), why: 'a trailing decimal comma, on the way to "1,5"' },
        { typed: '.', reading: UNREADABLE, why: 'a decimal point alone is not an amount' },
        { typed: '1/2', reading: amount(0.5, 'measure'), why: 'an ASCII fraction' },
        { typed: '½', reading: amount(0.5, 'measure'), why: 'a unicode fraction' },
        { typed: '1 1/2', reading: amount(1.5, 'measure'), why: 'a mixed number' },
        { typed: '1½', reading: amount(1.5, 'measure'), why: 'a mixed number with a unicode fraction' },
        { typed: '1-1/2', reading: amount(1.5, 'measure'), why: 'a hyphenated mixed number' },
        { typed: '1,000', reading: amount(1000, 'locale'), why: 'a thousands comma' },
        { typed: '٣', reading: amount(3, 'measure'), why: 'a non-ASCII decimal digit' },
        { typed: '1,5000', reading: UNREADABLE, why: 'an ambiguous comma reads no amount rather than a wrong one' },
        { typed: '0', reading: UNREADABLE, why: 'zero is not an amount' },
        { typed: '-1', reading: UNREADABLE, why: 'a negative is not an amount' },
        { typed: 'abc', reading: UNREADABLE, why: 'words are not an amount' },
        { typed: '1/', reading: UNREADABLE, why: 'a half-typed fraction is not an amount yet' },
        { typed: '2 cups', reading: UNREADABLE, why: 'a unit in the amount field is not one amount' },
        { typed: '2-3', reading: UNREADABLE, why: 'a range in one bound is not one amount' },
        { typed: '2 to 3', reading: UNREADABLE, why: 'a worded range in one bound is not one amount' },
    ])('reads "$typed" — $why', ({ typed, reading }) => {
        expect(readAmountField(typed, 'en-US')).toEqual(reading);
    });
});

describe('statedUnitOf', () => {
    // Spec §7.5.3: the unit the cook typed is the cook's own statement, whatever spelling `normalizeUnit` would give it.
    it.each([
        { typed: '2 tbsp olive oil', unit: 'tbsp', why: 'an abbreviation stays an abbreviation' },
        { typed: '2 Tbsp. oil', unit: 'Tbsp.', why: "case and the full stop are the cook's" },
        { typed: '2 cups of flour', unit: 'cups', why: 'a plural stays plural, the `of` belongs to the search' },
        { typed: '2 T salt', unit: 'T', why: 'a case-sensitive unit keeps its case' },
        { typed: '200g butter', unit: 'g', why: 'a unit glued to its amount is split off' },
        { typed: '1 handful parsley', unit: 'handful', why: 'a subjective unit is a stated unit' },
        { typed: '1 large onion', unit: 'large', why: 'a size word is a stated unit' },
        { typed: '2 Extra Large eggs', unit: 'Extra Large', why: "a two-word size word keeps the cook's case" },
        { typed: '2 fl oz milk', unit: 'fl oz', why: 'a two-word unit is kept whole' },
        { typed: '2 onions', unit: '', why: 'an amount with no unit states none' },
        { typed: 'salt', unit: '', why: 'no amount, no measure' },
        { typed: 'a handful of parsley', unit: '', why: 'no amount this reader reads, so no measure text' },
    ])('reads "$typed" as "$unit" — $why', ({ typed, unit }) => {
        expect(statedUnitOf(readLeadingMeasure(typed))).toBe(unit);
    });

    it("is the cook's spelling where the reading's own unit is normalized", () => {
        const reading = readLeadingMeasure('2 tbsp olive oil');

        expect(reading.unit).toBe('tablespoon');
        expect(statedUnitOf(reading)).toBe('tbsp');
    });
});

/**
 * Owner ruling 2026-11-06: `dried`, `frozen` and `canned` are part of WHICH food a cook typed, so the reader keeps them
 * in the food search. Only the text after the first comma is preparation.
 */
describe('readLeadingMeasure — a form the cook buys stays in the food search', () => {
    it.each([
        ['1 tsp dried thyme', 'dried thyme', ''],
        ['1 cup frozen peas, thawed', 'frozen peas', 'thawed'],
        ['2 cups canned tomatoes', 'canned tomatoes', ''],
    ])('reads "%s" with the food %j', (typed, search, preparation) => {
        expect(readLeadingMeasure(typed)).toMatchObject({ search, preparation });
    });
});

/**
 * Owner ruling 2026-11-06: `whipped` before the food is part of the food a cook typed, and after the first comma it is
 * the preparation. The paste row (`pastedLines.test.ts`) answers the same two lines the same way.
 */
describe('readLeadingMeasure — whipped is placed by where the cook typed it', () => {
    it.each([
        ['1 cup whipped cream', 'whipped cream', ''],
        ['1 cup heavy cream, whipped', 'heavy cream', 'whipped'],
    ])('reads "%s" with the food %j', (typed, search, preparation) => {
        expect(readLeadingMeasure(typed)).toMatchObject({ search, preparation });
    });
});
