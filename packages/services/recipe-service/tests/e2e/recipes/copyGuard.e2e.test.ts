/**
 * A copy of a public version stays private (003B-FR-062a), against the REAL stack (booted app + Docker Postgres): the clone's
 * stored columns, and that no request on a copy or on the public version ends in a database refusal.
 */
import { recipeSchema } from '@kitchensink/recipe-core';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PUBLIC_CONFIRMATION_AS_SHOWN } from '../../../src/__fixtures__/index.js';
import { asPrincipal } from '../../support/asPrincipal.js';
import { insertRow } from '../../support/insertRow.js';
import { insertSourceRecord } from '../../support/insertSourceRecord.js';
import { ensureFoodLookup, insertIngredientLine } from '../../support/lineChain.js';
import { recipeDb } from '../../support/roleDb.js';
import { bootRecipeApp, type BootedRecipeApp } from '../harness.js';

const roleDb = recipeDb();
const COOK = '01JCOPYGUARDE2E0000000001';
const AUTHOR = '01JCOPYGUARDE2E0000000002';

describe('a copy of a public version over the wire', () => {
    let booted: BootedRecipeApp;
    let pool: pg.Pool;
    let versionId: string;
    let recordId: string;
    let copyId: string;

    const cleanup = async (): Promise<void> => {
        await pool.query('DELETE FROM recipes WHERE owner_id = ANY($1)', [[COOK, AUTHOR]]);
    };

    const call = (cook: string, method: string, path: string, body: unknown): Promise<Response> =>
        asPrincipal(cook, () =>
            fetch(`${booted.baseUrl}${path}`, {
                method,
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(body),
            }),
        );

    const storedOf = async (id: string): Promise<Record<string, unknown> | undefined> => {
        const { rows } = await pool.query<Record<string, unknown>>(
            `SELECT visibility, status, origin, source_record_id, source_page_key, public_credit, engine_version,
                    wording_hold FROM recipes WHERE id = $1`,
            [id],
        );

        return rows.at(0);
    };

    beforeAll(async () => {
        booted = await bootRecipeApp({ databaseUrl: roleDb.appUrl, devAuthUserId: COOK });
        pool = new pg.Pool({ connectionString: roleDb.appUrl, max: 2 });
        await cleanup();

        const record = await insertSourceRecord(pool);
        recordId = record.id;
        const version = await insertRow<{ id: string }>(pool, 'recipes', {
            owner_id: AUTHOR,
            title: 'Rewritten soup',
            description: '',
            prep_time_minutes: 1,
            cook_time_minutes: 1,
            total_time_minutes: 2,
            servings: 4,
            visibility: 'public',
            cuisine: 'German',
            status: 'published',
            origin: 'commiseWritten',
            source_record_id: record.id,
            source_page_key: record.page_key,
            public_credit: 'free',
        });
        versionId = version.id;
        const foodLookupId = await ensureFoodLookup(pool, { arm: 'declared', name: 'potato' });
        await insertIngredientLine(pool, { recipeId: versionId, foodLookupId, quantity: 1, unit: 'kg' });

        const cloned = await call(COOK, 'POST', `/api/v1/recipes/${versionId}/clone`, {});
        expect(cloned.status).toBe(201);
        copyId = recipeSchema.pick({ id: true }).parse(await cloned.json()).id;
    });

    afterAll(async () => {
        await cleanup();
        await pool.end();
        await booted.close();
    });

    it('is a private draft with the record and credit, and none of the public version’s own columns', async () => {
        expect(await storedOf(copyId)).toEqual({
            visibility: 'private',
            status: 'draft',
            origin: 'unstated',
            source_record_id: recordId,
            source_page_key: null,
            public_credit: 'free',
            engine_version: null,
            wording_hold: false,
        });
    });

    it('is refused Public, and nothing is written', async () => {
        const response = await call(COOK, 'PATCH', `/api/v1/recipes/${copyId}/visibility`, {
            visibility: 'public',
            publicConfirmation: PUBLIC_CONFIRMATION_AS_SHOWN,
        });

        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ details: { reason: 'REFUSAL_PUBLIC_VERSION_COPY' } });
        expect(await storedOf(copyId)).toMatchObject({ visibility: 'private', origin: 'unstated' });
    });

    it.each([
        ['the copy', (): [string, string] => [COOK, copyId]],
        ['the public version', (): [string, string] => [AUTHOR, versionId]],
    ])('answers "I wrote this" on %s with the source lock', async (_name, target) => {
        const [owner, id] = target();

        const response = await call(owner, 'PATCH', `/api/v1/recipes/${id}`, {
            expectedVersion: 1,
            statement: { kind: 'authored', wording: { version: 'statementAuthored.v1', locale: 'en' } },
        });

        expect(response.status).toBe(403);
        expect(await response.json()).toMatchObject({ details: { reason: 'SOURCE_LOCKED' } });
    });

    it('keeps both refusals when the copy’s clone link is empty, as an erasure leaves it', async () => {
        await pool.query('UPDATE recipes SET cloned_from_id = NULL WHERE id = $1', [copyId]);

        const publish = await call(COOK, 'PATCH', `/api/v1/recipes/${copyId}/visibility`, {
            visibility: 'public',
            publicConfirmation: PUBLIC_CONFIRMATION_AS_SHOWN,
        });
        const wrote = await call(COOK, 'PATCH', `/api/v1/recipes/${copyId}`, {
            expectedVersion: 1,
            statement: { kind: 'authored', wording: { version: 'statementAuthored.v1', locale: 'en' } },
        });

        expect(publish.status).toBe(400);
        expect(await publish.json()).toMatchObject({ details: { reason: 'REFUSAL_PUBLIC_VERSION_COPY' } });
        expect(wrote.status).toBe(403);
        expect(await wrote.json()).toMatchObject({ details: { reason: 'SOURCE_LOCKED' } });
        expect(await storedOf(copyId)).toMatchObject({ visibility: 'private', status: 'draft', origin: 'unstated' });
    });
});
