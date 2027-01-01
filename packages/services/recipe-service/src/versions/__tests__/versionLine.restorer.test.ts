/**
 * `VersionLineRestorer` — turns a snapshot's lines into the lines a restore writes (plan 002 R52).
 *
 * The per-line decision is the pure `decideRestoreLine` (its own table test). What this file pins is the I/O
 * around it: the bindings are read once, a name is declared once however many lines carry it, and an
 * unrestorable line refuses the whole restore BEFORE anything is written.
 */
import { describe, expect, it, vi } from 'vitest';
import { RecipeErrorCode, type RecipeIngredient } from '@kitchensink/recipe-core';

import type { FoodLookupArm } from '../../database/schema/foodLookupArm.js';
import type { IngredientLineIdentity } from '../../ingredients/domain/ingredientLineIdentity.js';
import type { IngredientsService } from '../../ingredients/ingredients.service.js';
import type { LineIdentityReader } from '../../ingredients/lineIdentity.reader.js';
import { isRecipeDomainError } from '../../recipes/recipe.error.js';
import { VersionLineRestorer } from '../versionLine.restorer.js';

const AT = new Date('2026-09-30T00:00:00.000Z');
const ROOT: FoodLookupArm = { kind: 'root', lookupId: 'l-root', foodId: 'food-1', foodOwnerId: null, createdAt: AT };

function snapshotLine(over: Partial<RecipeIngredient>): RecipeIngredient {
    return {
        id: 'line-1',
        recipeId: 'recipe-1',
        ingredientId: 'l-root',
        quantity: { kind: 'exact', value: 2 },
        unit: 'cup',
        sortOrder: 0,
        isUserEntered: false,
        ...over,
    };
}

function build(identities: ReadonlyMap<string, IngredientLineIdentity>) {
    const identify = vi.fn().mockResolvedValue(identities);
    const createFreeform = vi.fn((name: string, isWholeLine: boolean) =>
        Promise.resolve({ id: isWholeLine ? `whole:${name}` : `declared:${name}` }),
    );

    return {
        restorer: new VersionLineRestorer(
            { identify } as unknown as LineIdentityReader,
            // ⛔ Only `createFreeform`: a restore never resolves a name, so any other call on the service throws here.
            { createFreeform } as unknown as IngredientsService,
        ),
        identify,
        createFreeform,
    };
}

describe('VersionLineRestorer.restoreLines', () => {
    it('reuses a live binding and carries every fact about the line, never a name', async () => {
        const { restorer, identify, createFreeform } = build(
            new Map<string, IngredientLineIdentity>([
                ['l-root', { arm: ROOT, name: 'Beef brisket', presence: 'present', food: { rootId: ROOT.foodId } }],
            ]),
        );

        const lines = await restorer.restoreLines(undefined, [
            snapshotLine({
                ingredientName: 'Beef brisket',
                displayText: 'trimmed',
                note: '9 inch',
                preparation: 'sliced',
                groupLabel: 'Meat',
                userCalories: 40,
            }),
        ]);

        expect(identify).toHaveBeenCalledWith(undefined, ['l-root'], 'postCommit');
        expect(createFreeform).not.toHaveBeenCalled();
        expect(lines).toStrictEqual([
            {
                ingredientId: 'l-root',
                quantity: { kind: 'exact', value: 2 },
                unit: 'cup',
                displayText: 'trimmed',
                note: '9 inch',
                preparation: 'sliced',
                groupLabel: 'Meat',
                userCalories: 40,
            },
        ]);
    });

    it('⛔ OMITS a preparation, section, displayText and note the snapshot did not carry, rather than restoring `""`', async () => {
        // A restore that cannot carry a field silently strips it; one that invents `""` restores a value the cook
        // never wrote. Both fields sit on the BASE request schema (U26/U27) precisely so a restore can carry them.
        const { restorer } = build(
            new Map<string, IngredientLineIdentity>([
                ['l-root', { arm: ROOT, name: 'Beef brisket', presence: 'present', food: { rootId: ROOT.foodId } }],
            ]),
        );

        const [line] = await restorer.restoreLines(undefined, [snapshotLine({})]);

        expect(line).not.toHaveProperty('preparation');
        expect(line).not.toHaveProperty('groupLabel');
        expect(line).not.toHaveProperty('displayText');
        expect(line).not.toHaveProperty('note');
    });

    it('⛔ declares a name ONCE however many lines carry it, and never resolves one to another food', async () => {
        const { restorer, createFreeform } = build(new Map());

        const lines = await restorer.restoreLines(undefined, [
            snapshotLine({ ingredientId: 'l-gone-1', ingredientName: 'Beef brisket' }),
            snapshotLine({ ingredientId: 'l-gone-2', ingredientName: 'Beef brisket', sortOrder: 1 }),
            snapshotLine({ ingredientId: 'l-gone-3', ingredientName: 'Yuzu kosho', isUserEntered: true, sortOrder: 2 }),
        ]);

        expect(createFreeform).toHaveBeenCalledTimes(2);
        expect(createFreeform).toHaveBeenCalledWith('Beef brisket', false);
        expect(createFreeform).toHaveBeenCalledWith('Yuzu kosho', false);
        expect(lines.map((line) => line.ingredientId)).toStrictEqual([
            'declared:Beef brisket',
            'declared:Beef brisket',
            'declared:Yuzu kosho',
        ]);
    });

    it('⛔ declares a marked and an unmarked line with the same words apart, and the marked one with its mark', async () => {
        const { restorer, createFreeform } = build(new Map());

        await restorer.restoreLines(undefined, [
            snapshotLine({ ingredientId: 'l-gone-1', ingredientName: 'For the sauce' }),
            snapshotLine({
                ingredientId: 'l-gone-2',
                ingredientName: 'For the sauce',
                isWholeLine: true,
                sortOrder: 1,
            }),
        ]);

        expect(createFreeform.mock.calls).toStrictEqual([
            ['For the sauce', false],
            ['For the sauce', true],
        ]);
    });

    it('⛔ refuses the whole restore with 409 VERSION_LINE_UNRESTORABLE, naming the positions, before any write', async () => {
        const { restorer, createFreeform } = build(new Map());

        const outcome = await restorer
            .restoreLines(undefined, [
                snapshotLine({ ingredientId: 'l-gone-1', ingredientName: 'Beef brisket' }),
                snapshotLine({ ingredientId: 'l-gone-2', sortOrder: 1 }),
            ])
            .then(
                () => 'restored',
                (error: unknown) => error,
            );

        expect(isRecipeDomainError(outcome) && outcome.code).toBe(RecipeErrorCode.VERSION_LINE_UNRESTORABLE);
        expect(isRecipeDomainError(outcome) && outcome.details).toStrictEqual({ positions: [1] });
        expect(createFreeform).not.toHaveBeenCalled();
    });
});
