/**
 * 003A T013: each input of the open-to-web rule closes it on its own, from one row where everything is open. The
 * open row must answer `full`, or every closed row below would pass for a rule that answers nothing but `notAvailable`.
 */
import { describe, expect, it } from 'vitest';

import { READABILITY_TABLE } from '../../../../tests/support/readabilityTable.js';
import type { ContentReadings, OpenToWebInput } from '../openToWebInputs.js';
import { openToWeb } from '../openToWebSpecification.js';
import { PENDING_READINGS } from '../pendingReadings.js';

const ALL_OPEN: OpenToWebInput = {
    recipe: {
        ownerId: 'owner-1',
        visibility: 'public',
        status: 'published',
        heldFromReaders: false,
        deletedAt: null,
    },
    readings: { hold: 'open', rightsLabel: 'open', licence: 'open', restriction: 'none' },
};

/** Every value of every reading that must close. Typed over the readings, so a new reading needs a row. */
const CLOSING: { readonly [K in keyof ContentReadings]: readonly ContentReadings[K][] } = {
    hold: ['closed', 'unknown'],
    rightsLabel: ['closed', 'unknown'],
    licence: ['closed', 'unknown'],
    restriction: ['decision', 'hide', 'unknown'],
};

const CLOSING_RECIPES: readonly (readonly [string, Partial<OpenToWebInput['recipe']>])[] = [
    ['private', { visibility: 'private' }],
    ['a draft', { status: 'draft' }],
    ['deleted', { deletedAt: new Date('2026-01-01T00:00:00.000Z') }],
    ['held from readers', { heldFromReaders: true }],
];

describe('openToWeb', () => {
    it('answers full when the row is readable signed out and every reading is open', () => {
        expect(openToWeb(ALL_OPEN)).toBe('full');
    });

    it.each(CLOSING_RECIPES)('closes a recipe that is %s', (_name, override) => {
        expect(openToWeb({ ...ALL_OPEN, recipe: { ...ALL_OPEN.recipe, ...override } })).toBe('notAvailable');
    });

    const readingRows = Object.entries(CLOSING).flatMap(([reading, values]) =>
        values.map((value) => [reading, value] as const),
    );

    it.each(readingRows)('closes when %s is %s', (reading, value) => {
        expect(openToWeb({ ...ALL_OPEN, readings: { ...ALL_OPEN.readings, [reading]: value } })).toBe('notAvailable');
    });
});

describe('the dark build', () => {
    it('pins the pending readings, so one reading opened by mistake is seen', () => {
        expect(PENDING_READINGS).toEqual({
            hold: 'unknown',
            rightsLabel: 'unknown',
            licence: 'unknown',
            restriction: 'none',
        });
    });

    it.each(READABILITY_TABLE)('answers notAvailable for $label with the pending readings', (row) => {
        const recipe = {
            ownerId: 'owner-1',
            visibility: row.visibility,
            status: row.status,
            heldFromReaders: row.held,
            deletedAt: row.deleted ? new Date('2026-01-01T00:00:00.000Z') : null,
        };

        expect(openToWeb({ recipe, readings: PENDING_READINGS })).toBe('notAvailable');
    });
});
