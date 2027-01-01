/**
 * What the two lookups of a public recipe's address answer. The database reads are proved in the LOCAL e2e tier.
 */
import { describe, expect, it } from 'vitest';

import { makeRecipeRow } from '../../__fixtures__/index.js';
import { PENDING_READINGS } from '../domain/pendingReadings.js';
import type { ContentReadings } from '../domain/openToWebInputs.js';
import type { PublicAddressDal, PublicAddressRow } from '../dal/publicAddress.dal.js';
import { PublicAddressService } from '../publicAddress.service.js';

const ROW_ID = '0f0f0f0f-0000-4000-8000-00000000000a';
const PUBLIC_ID = '0f0f0f0f-0000-4000-8000-00000000000b';
const OPEN: ContentReadings = { hold: 'open', rightsLabel: 'open', licence: 'open', restriction: 'none' };

function makeRow(overrides: Partial<PublicAddressRow> = {}): PublicAddressRow {
    return {
        ...makeRecipeRow({ id: ROW_ID, visibility: 'public', status: 'published' }),
        heldFromReaders: false,
        publicId: PUBLIC_ID,
        ...overrides,
    };
}

function serviceOver(row: PublicAddressRow | undefined, readings: ContentReadings = OPEN): PublicAddressService {
    const dal: Pick<PublicAddressDal, 'isRetired' | 'findRecipe'> = {
        isRetired: () => Promise.resolve(true),
        findRecipe: () => Promise.resolve(row),
    };

    return new PublicAddressService(dal, readings);
}

describe('PublicAddressService.isRetired', () => {
    it('gives the answer of the ended ids', async () => {
        await expect(serviceOver(undefined).isRetired('en-US', PUBLIC_ID)).resolves.toBe(true);
    });

    it.each([
        ['a locale that is no route locale', 'en', PUBLIC_ID],
        ['a pseudo locale', 'en-XA', PUBLIC_ID],
        ['an id that is no UUID', 'en-US', 'soup'],
    ])('says no for %s without a read', async (_case, locale, id) => {
        await expect(serviceOver(undefined).isRetired(locale, id)).resolves.toBe(false);
    });
});

describe('PublicAddressService.publicIdOf', () => {
    it.each([
        ['its row id', ROW_ID],
        ['its public id', PUBLIC_ID],
    ])('gives the public id of an open recipe asked by %s', async (_case, id) => {
        await expect(serviceOver(makeRow()).publicIdOf('en-US', id)).resolves.toBe(PUBLIC_ID);
    });

    it.each([
        ['private', { visibility: 'private' }],
        ['a draft', { status: 'draft' }],
        ['held', { heldFromReaders: true }],
        ['deleted', { deletedAt: new Date('2026-01-01T00:00:00.000Z') }],
    ] as const)('gives nothing for a recipe that is %s', async (_case, overrides) => {
        await expect(serviceOver(makeRow(overrides)).publicIdOf('en-US', PUBLIC_ID)).resolves.toBeUndefined();
    });

    it('gives nothing for a marked recipe asked by its row id, in either letter case', async () => {
        const service = serviceOver(makeRow({ authorErased: true }));

        await expect(service.publicIdOf('en-US', ROW_ID)).resolves.toBeUndefined();
        await expect(service.publicIdOf('en-US', ROW_ID.toUpperCase())).resolves.toBeUndefined();
    });

    it('gives the public id of an open marked recipe asked by its public id, in either letter case', async () => {
        const service = serviceOver(makeRow({ authorErased: true }));

        await expect(service.publicIdOf('en-US', PUBLIC_ID)).resolves.toBe(PUBLIC_ID);
        await expect(service.publicIdOf('en-US', PUBLIC_ID.toUpperCase())).resolves.toBe(PUBLIC_ID);
    });

    it('gives nothing while the readings are pending', async () => {
        await expect(serviceOver(makeRow(), PENDING_READINGS).publicIdOf('en-US', PUBLIC_ID)).resolves.toBeUndefined();
    });

    it.each([
        ['no recipe', undefined, 'en-US', PUBLIC_ID],
        ['a wrong locale', makeRow(), 'fr-FR', PUBLIC_ID],
        ['an id that is no UUID', makeRow(), 'en-US', 'soup'],
    ])('gives nothing for %s', async (_case, row, locale, id) => {
        await expect(serviceOver(row).publicIdOf(locale, id)).resolves.toBeUndefined();
    });
});
