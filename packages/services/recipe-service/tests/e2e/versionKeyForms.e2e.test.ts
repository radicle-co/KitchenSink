/**
 * An archived version opens and restores under either key form, through the assembled app, real Postgres and LocalStack.
 * The media-key form is read first. A second cook's recipe stands in the tables, so a read of the media keys that
 * ignored its join or its filter would take the other cook's keys.
 */
import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { parseMediaKey, recipeIdPrefix, recipeMediaPrefix, versionArchiveKeyUnder } from '@kitchensink/recipe-core';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PUBLIC_CONFIRMATION_AS_SHOWN } from '../../src/__fixtures__/index.js';
import { recipeDb } from '../support/roleDb.js';
import { bootRecipeApp, type BootedRecipeApp } from './harness.js';

const roleDb = recipeDb();
const S3_ENDPOINT = process.env['S3_ENDPOINT'] ?? 'http://localhost:4566';
const VERSIONS_BUCKET = process.env['S3_BUCKET_VERSIONS'] ?? 'commise-versions';

const OWNER = '01JKEYF0RMSE2E00WNER00000A';
const OTHER_OWNER = '01JKEYF0RMSE2E00WNER00000B';

describe('archived versions under both key forms (e2e, assembled app)', () => {
    let booted: BootedRecipeApp;
    let pool: pg.Pool;
    let s3: S3Client;
    /** Every object this file wrote: the bucket is shared with the other suites. */
    const written: string[] = [];

    beforeAll(async () => {
        booted = await bootRecipeApp({ databaseUrl: roleDb.appUrl, devAuthUserId: OWNER });
        pool = new pg.Pool({ connectionString: roleDb.appUrl, max: 3 });
        s3 = new S3Client({
            region: 'us-east-1',
            endpoint: S3_ENDPOINT,
            forcePathStyle: true,
            credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
        });
        await pool.query(
            `INSERT INTO recipes (owner_id, title, servings, prep_time_minutes, cook_time_minutes, total_time_minutes)
             VALUES ($1, 'another cook', 2, 5, 10, 15)`,
            [OTHER_OWNER],
        );
    });

    afterAll(async () => {
        await pool.query('DELETE FROM recipes WHERE owner_id IN ($1, $2)', [OWNER, OTHER_OWNER]);
        await pool.end();

        for (const Key of written) {
            await s3.send(new DeleteObjectCommand({ Bucket: VERSIONS_BUCKET, Key }));
        }

        s3.destroy();
        await booted.close();
    });

    /** A recipe whose version 1 the database no longer holds, with the two prefixes its objects may be under. */
    async function prunedRecipe(): Promise<{ url: string; recipeId: string; oldForm: string; newForm: string }> {
        const create = await fetch(`${booted.baseUrl}/api/v1/recipes`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
                publicConfirmation: PUBLIC_CONFIRMATION_AS_SHOWN,
                title: 'Live Title',
                servings: 2,
                prepTimeMinutes: 5,
                cookTimeMinutes: 10,
                totalTimeMinutes: 15,
                cuisine: 'Italian',
                ingredients: [
                    { ingredientId: '00000000-0000-4000-8000-0000000000aa', quantity: { kind: 'exact', value: 1 } },
                ],
                steps: [{ instruction: 'Mix.' }],
            }),
        });
        expect(create.status).toBe(201);
        const recipeId = ((await create.json()) as { id: string }).id;
        await pool.query('DELETE FROM recipe_versions WHERE recipe_id = $1', [recipeId]);
        const keys = await pool.query<{ owner_key: string; recipe_key: string }>(
            `SELECT o.media_key AS owner_key, r.media_key AS recipe_key
             FROM recipes r JOIN owner_media_keys o ON o.owner_id = r.owner_id WHERE r.id = $1`,
            [recipeId],
        );
        const row = keys.rows.at(0);

        if (!row) {
            throw new Error('test setup: the recipe or its owner has no media key');
        }

        return {
            url: `${booted.baseUrl}/api/v1/recipes/${recipeId}/versions/1`,
            recipeId,
            oldForm: recipeIdPrefix(OWNER, recipeId),
            newForm: recipeMediaPrefix({
                ownerKey: parseMediaKey(row.owner_key),
                recipeKey: parseMediaKey(row.recipe_key),
            }),
        };
    }

    /** An archived version 1 titled `title`, stored under `prefix`. */
    async function archive(recipeId: string, prefix: string, title: string): Promise<void> {
        const key = versionArchiveKeyUnder(prefix, 1);
        written.push(key);
        await s3.send(
            new PutObjectCommand({
                Bucket: VERSIONS_BUCKET,
                Key: key,
                ContentType: 'application/json',
                Body: JSON.stringify({
                    id: '00000000-0000-4000-8000-0000000000e1',
                    recipeId,
                    versionNumber: 1,
                    snapshot: {
                        version: 1,
                        title,
                        description: '',
                        steps: [{ stepNumber: 1, instruction: 'Mix.' }],
                        // A restore keeps the recipe published, so it needs a line.
                        ingredients: [
                            {
                                id: '00000000-0000-4000-8000-0000000000e2',
                                recipeId,
                                ingredientId: '00000000-0000-4000-8000-0000000000aa',
                                quantity: { kind: 'exact', value: 1 },
                                sortOrder: 0,
                                ingredientName: 'Flour',
                                isUserEntered: false,
                            },
                        ],
                        servings: 2,
                        prepTimeMinutes: 5,
                        cookTimeMinutes: 10,
                    },
                    createdBy: OWNER,
                    createdAt: '2026-07-19T00:00:00.000Z',
                }),
            }),
        );
    }

    async function titleOf(url: string): Promise<string> {
        const response = await fetch(url);
        expect(response.status).toBe(200);

        return ((await response.json()) as { snapshot: { title: string } }).snapshot.title;
    }

    async function restoredTitle(url: string): Promise<string> {
        const response = await fetch(`${url}/restore`, { method: 'POST' });
        expect(response.status).toBe(200);

        return ((await response.json()) as { recipe: { title: string } }).recipe.title;
    }

    it.each(['oldForm', 'newForm'] as const)('opens and restores a version archived under the %s', async (form) => {
        const recipe = await prunedRecipe();
        await archive(recipe.recipeId, recipe[form], `Archived under ${form}`);

        await expect(titleOf(recipe.url)).resolves.toBe(`Archived under ${form}`);
        await expect(restoredTitle(recipe.url)).resolves.toBe(`Archived under ${form}`);
    });

    it('reads the media-key form when both hold an object', async () => {
        const recipe = await prunedRecipe();
        await archive(recipe.recipeId, recipe.oldForm, 'Old object');
        await archive(recipe.recipeId, recipe.newForm, 'New object');

        await expect(titleOf(recipe.url)).resolves.toBe('New object');
    });
});
