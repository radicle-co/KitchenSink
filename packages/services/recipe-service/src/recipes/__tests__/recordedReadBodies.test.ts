/**
 * The bodies of the import view and of the recipe read, recorded before the public-version fields joined the contract
 * (003B-CT). Each test compares what the service builds with the recorded body, and checks that the published schema
 * keeps every key of it.
 */
import { readFile } from 'node:fs/promises';

import { describe, expect, it } from 'vitest';
import { recipeDetailSchema } from '@kitchensink/recipe-core';

import { makeIngredientLineRow, makeRecipeRow, makeRecipeStepRow } from '../../__fixtures__/index.js';
import { CallerToken } from '../../auth/CallerToken.js';
import type { ImportAllowanceDal } from '../../common/dal/importAllowance.dal.js';
import {
    FAKE_DATABASE,
    makeHeader,
    makeListedItem,
    makePrincipal,
    UNLIMITED_PRIVATE_SLOTS,
} from '../../import/__fixtures__/importFixtures.js';
import { ImportViewBuilder } from '../../import/importView.builder.js';
import { makeRecipeDetailAssembler } from '../__fixtures__/recipeDetailAssembler.fixture.js';
import type { RecipeAggregate } from '../dal/recipes.dal.js';
import { importViewSchema } from '../import.schema.js';

const LOOKUP_ID = '00000000-0000-4000-8000-00000000fd01';
const RECIPE_ID = '00000000-0000-4000-8000-00000000aa01';
const AT = new Date('2026-12-01T00:00:00.000Z');

/** A one-line recipe with fixed ids and dates, so its body is the same on every run. */
function aggregate(): RecipeAggregate {
    const recipe = makeRecipeRow({ id: RECIPE_ID, createdAt: AT, updatedAt: AT, sourceType: 'imported_public' });

    return {
        recipe,
        steps: [makeRecipeStepRow({ id: LOOKUP_ID, recipeId: RECIPE_ID, stepNumber: 1, instruction: 'Mix' })],
        ingredients: [
            makeIngredientLineRow({
                id: LOOKUP_ID,
                recipeId: RECIPE_ID,
                foodLookupId: LOOKUP_ID,
                quantity: '2',
                unit: 'cup',
                sourceLine: '2 cups onion',
            }),
        ],
    };
}

/** The body as the client gets it: through JSON. */
const overTheWire = (value: unknown): unknown => JSON.parse(JSON.stringify(value)) as unknown;

/** The recipe read of one viewer, over the wire. */
async function readBody(viewerId: string): Promise<unknown> {
    return overTheWire(
        await makeRecipeDetailAssembler().toDetailResponse(aggregate(), [], {
            budget: 'read',
            caller: CallerToken.fromAuthorizationHeader('Bearer fixture-caller'),
            viewerId,
        }),
    );
}

/** A recorded body, by file name. */
const recorded = async (name: string): Promise<unknown> =>
    JSON.parse(await readFile(new URL(`./recordedBodies/${name}.json`, import.meta.url), 'utf8')) as unknown;

describe('the bodies recorded before the public-version fields', () => {
    it('the import view', async () => {
        const builder = new ImportViewBuilder(
            {
                countsByStage: () =>
                    Promise.resolve({ total: 2, received: 1, parsing: 0, matched: 0, saved: 1, refused: 0 }),
                verdictFingerprint: () => Promise.resolve({ count: 0, latest: null }),
                countUnsavedPrivate: () => Promise.resolve(0),
            },
            {
                findPage: () =>
                    Promise.resolve([
                        makeListedItem({
                            ordinal: 0,
                            title: 'Soup',
                            stage: 'saved',
                            statementKind: 'authored',
                            recipeId: RECIPE_ID,
                            savedAt: AT,
                        }),
                        makeListedItem({ ordinal: 1, title: 'Stew' }),
                    ]),
            },
            {
                stateOf: (() =>
                    Promise.resolve({ limit: 1000, used: 7, resetsAt: null })) satisfies ImportAllowanceDal['stateOf'],
            },
            FAKE_DATABASE,
            UNLIMITED_PRIVATE_SLOTS,
            { offersFor: () => Promise.resolve(new Map()) },
        );
        const body = overTheWire(
            await builder.build(makePrincipal(), makeHeader({ visibility: 'private' }), { limit: 100 }),
        );

        expect(body).toStrictEqual(await recorded('importView'));
        expect(importViewSchema.parse(body)).toStrictEqual(body);
    });

    it.each([
        ['owner', aggregate().recipe.ownerId],
        ['stranger', '01JFIXTUREVIEWER000000000A'],
    ])('the recipe read for the %s', async (who, viewerId) => {
        const body = await readBody(viewerId);

        expect(body).toStrictEqual(await recorded(`recipeRead.${who}`));
        expect(recipeDetailSchema.parse(body)).toStrictEqual(body);
    });
});
