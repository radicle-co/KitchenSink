/**
 * The two import routes the public version needs: one item read by its ordinal, and the delete of an import. Written
 * from `specs/003B-public-rewrite/contracts/publicVersion.api.md`.
 */
import { describe, expect, it } from 'vitest';

import { NotFoundError, RecipeServiceClient } from '../index.js';
import { FIXTURE_IMPORT_UUID, makeImportView } from '../__fixtures__/publicVersion.js';
import { callsOf, requestAt, stubFetch } from './utils/fetchDouble.js';

const BASE = 'https://recipes.example.test';
const IMPORT = `${BASE}/api/v1/import/${FIXTURE_IMPORT_UUID}`;

function makeClient(fetchMock: typeof fetch): RecipeServiceClient {
    return new RecipeServiceClient({ baseUrl: BASE, token: 'tok', fetch: fetchMock });
}

describe('RecipeServiceClient — one import item', () => {
    it.each([
        { ordinal: 0, url: `${IMPORT}?limit=1` },
        { ordinal: 1, url: `${IMPORT}?limit=1&after=0` },
        { ordinal: 7, url: `${IMPORT}?limit=1&after=6` },
    ])('reads the item at ordinal $ordinal with the allowance', async ({ ordinal, url }) => {
        const view = makeImportView(ordinal);
        const fetchMock = stubFetch(200, view);

        const read = await makeClient(fetchMock).getImportItem(FIXTURE_IMPORT_UUID, ordinal);

        expect(read).toEqual({ item: view.items[0], allowance: view.allowance });
        expect(callsOf(fetchMock)).toHaveLength(1);
        expect(requestAt(fetchMock)).toMatchObject({ method: 'GET', url });
    });

    it('is not found when the answer holds another item at that place', async () => {
        const fetchMock = stubFetch(200, makeImportView(9));

        await expect(makeClient(fetchMock).getImportItem(FIXTURE_IMPORT_UUID, 3)).rejects.toThrow(NotFoundError);
    });

    it('deletes an import (204)', async () => {
        const fetchMock = stubFetch(204);

        await makeClient(fetchMock).deleteImport(FIXTURE_IMPORT_UUID);

        expect(callsOf(fetchMock)).toHaveLength(1);
        expect(requestAt(fetchMock)).toMatchObject({ method: 'DELETE', url: IMPORT });
    });
});
