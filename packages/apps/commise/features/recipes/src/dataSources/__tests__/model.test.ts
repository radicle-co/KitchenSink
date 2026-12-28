/**
 * The Data sources card's pure model (plan R55, design §S16): what heads a card, when the full name shows under it,
 * the links' accessible names, and which addresses may become a link at all.
 *
 * Both platforms render from this one model, so a rule here cannot hold on one platform and not the other.
 */
import { describe, expect, it } from 'vitest';

import type { DataSourceView } from '@kitchensink/food-service-client';

import { dataSourcesMessages } from '../messages.js';
import { dataSourceCardModel, piecesAroundDates, sourceCardLayoutOf } from '../model.js';

const messages = dataSourcesMessages.en;

/** USDA as the endpoint sends it. */
const USDA: DataSourceView = {
    id: 'usda',
    shortName: 'USDA',
    name: 'FoodData Central',
    publisher: 'U.S. Department of Agriculture, Agricultural Research Service',
    edition: 'SR Legacy 2018-04, Foundation 2026-04-30',
    licenceName: 'CC0 1.0 Universal',
    licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    attribution: 'U.S. Department of Agriculture, Agricultural Research Service. FoodData Central.',
    attributionLanguage: 'en',
    homepage: 'https://fdc.nal.usda.gov/',
    converted: false,
};

describe('dataSourceCardModel', () => {
    it('heads a card with the short name and shows the full name under it', () => {
        const card = dataSourceCardModel(USDA, messages);

        expect(card.heading).toBe('USDA');
        expect(card.fullName).toBe('FoodData Central');
    });

    it('heads a card with the full name, shown once, when the source has no short name', () => {
        const { shortName: _omitted, ...swiss } = { ...USDA, name: 'Swiss Food Composition Database' };
        const card = dataSourceCardModel(swiss, messages);

        expect(card.heading).toBe('Swiss Food Composition Database');
        expect(card.fullName).toBeUndefined();
    });

    it('names the licence link by the licence and the source it licenses', () => {
        expect(dataSourceCardModel(USDA, messages).licence?.accessibleName).toBe('CC0 1.0 Universal, license for USDA');
    });

    it('names the website link by the source', () => {
        expect(dataSourceCardModel(USDA, messages).homepage?.accessibleName).toBe('Source website, USDA');
    });

    it('inserts a name literally, even one holding a replacement pattern', () => {
        const card = dataSourceCardModel({ ...USDA, shortName: 'A$&B' }, messages);

        expect(card.homepage?.accessibleName).toBe('Source website, A$&B');
    });

    it('links only to an http(s) address, so a hostile address never becomes a link', () => {
        const card = dataSourceCardModel(
            { ...USDA, licenceUrl: 'javascript:alert(1)', homepage: 'intent://scan/#Intent;end' },
            messages,
        );

        expect(card.licence).toBeNull();
        expect(card.homepage).toBeNull();
    });

    it('links to the address the source gives, as a verified href', () => {
        const card = dataSourceCardModel(USDA, messages);

        expect(card.licence?.href).toBe('https://creativecommons.org/publicdomain/zero/1.0/');
        expect(card.homepage?.href).toBe('https://fdc.nal.usda.gov/');
    });
});

// One rule for both platforms: the width in units of text (the card's content width over the text scale).
describe('sourceCardLayoutOf', () => {
    it.each([
        [319.9, 1, 'stacked'],
        [320, 1, 'beside'],
        [575.9, 1, 'beside'],
        [576, 1, 'roomy'],
        [358, 2, 'stacked'],
        [1152, 2, 'roomy'],
    ] as const)('lays out %d points at text scale %d as %s', (width, scale, layout) => {
        expect(sourceCardLayoutOf(width, scale)).toBe(layout);
    });
});

describe('piecesAroundDates', () => {
    it.each([
        [
            '2026-04-30 release',
            [
                { at: 0, text: '2026-04-30', isDate: true },
                { at: 10, text: ' release', isDate: false },
            ],
        ],
        [
            'Release of 2026-04',
            [
                { at: 0, text: 'Release of ', isDate: false },
                { at: 11, text: '2026-04', isDate: true },
            ],
        ],
    ])('cuts %s into exactly its pieces, none of them empty', (text, pieces) => {
        expect(piecesAroundDates(text)).toEqual(pieces);
    });

    const USDA_EDITION = 'SR Legacy 2018-04, Foundation 2026-04-30, FNDDS 2021-2023, Branded 2026-04-30';

    it.each([
        ['the USDA edition', USDA_EDITION, ['2018-04', '2026-04-30', '2021-2023', '2026-04-30']],
        ['a credit with a date', 'Ciqual, updated 2025-11-03. Anses.', ['2025-11-03']],
        ['a text that starts with a date', '2026-04-30 release', ['2026-04-30']],
        ['a text that ends with a date', 'Release of 2026-04', ['2026-04']],
        ['a text without one', 'FoodData Central', []],
        ['a web identifier that holds digits and hyphens', 'https://doi.org/10.25826/Data20251217-134202-0', []],
        ['a longer number that ends like a year and month', 'Lot 12025-04', []],
        ['a year and month that runs on into a longer number', 'Lot 2025-041', []],
    ])('keeps every letter of %s and marks its dates', (_what, text, dates) => {
        const pieces = piecesAroundDates(text);

        expect(pieces.map((piece) => piece.text).join('')).toBe(text);
        expect(pieces.filter((piece) => piece.isDate).map((piece) => piece.text)).toEqual(dates);
        expect(pieces.every((piece) => text.startsWith(piece.text, piece.at))).toBe(true);
    });
});
