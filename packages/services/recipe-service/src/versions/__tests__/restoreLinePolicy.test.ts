/**
 * `decideRestoreLine` — what a version restore does with each line of the snapshot (plan 002 R52).
 *
 * A snapshot stores the line's binding id and the name the saving cook could share. At restore time the binding
 * may still stand, may point at a food that is gone or withdrawn, or may be gone itself. Every case is a row of
 * the table below, so a changed rule shows up as a changed row.
 *
 * ⛔ A restore binds what the version DEFINED (owner ruling 4, 2026-11-03). Where the food or the binding is gone it
 * never asks the resolution cascade or food for a stand-in: that would pick another food for the cook with no choice.
 * It declares the frozen name instead, so the line comes back unbound with its name and the cook picks through the
 * lookup like any other unbound line.
 */
import { describe, expect, it } from 'vitest';

import type { FoodLookupArm, UnresolvedArm } from '../../database/schema/foodLookupArm.js';
import type { FoodPresence, IngredientLineIdentity } from '../../ingredients/domain/ingredientLineIdentity.js';
import { canonicalIngredientName, type CanonicalIngredientName } from '../../ingredients/domain/ingredientName.js';
import { decideRestoreLine, type RestoreLineDecision, type SnapshotLineFacts } from '../domain/restoreLinePolicy.js';

const AT = new Date('2026-09-30T00:00:00.000Z');
const ROOT: FoodLookupArm = { kind: 'root', lookupId: 'l-root', foodId: 'food-1', foodOwnerId: null, createdAt: AT };
const VARIANT: FoodLookupArm = { kind: 'variant', lookupId: 'l-variant', foodVariantId: 'var-1', createdAt: AT };

function unresolved(reasonCode: UnresolvedArm['failure']['reasonCode']): UnresolvedArm {
    return {
        kind: 'unresolved',
        lookupId: 'l-unresolved',
        createdAt: AT,
        failure: {
            unresolvedFoodId: 'f1',
            name: 'Yuzu kosho',
            normalizedKey: 'yuzu kosho',
            reasonCode,
            status: reasonCode === 'author_declared' ? 'UNRESOLVED' : 'NOT_FOUND',
            foodHandleId: null,
            tiersConsulted: [],
            tiersUnavailable: [],
            attempts: 1,
            settledLookupId: null,
            isWholeLine: false,
        },
    };
}

/** A name in canonical form, for an expected decision. */
function canonical(raw: string): CanonicalIngredientName {
    const name = canonicalIngredientName(raw);

    if (name === undefined) {
        throw new Error(`"${raw}" has no visible content`);
    }

    return name;
}

/** An identity as `deriveIngredientLineIdentity` would build it: a line food named carries its food. */
const bound = (arm: FoodLookupArm, presence: FoodPresence, name?: string): IngredientLineIdentity =>
    (presence === 'present' || presence === 'withdrawn') && name !== undefined
        ? { arm, name, presence, food: { rootId: arm.kind === 'root' ? arm.foodId : 'root-of-variant' } }
        : { arm, name, presence: presence === 'present' || presence === 'withdrawn' ? 'gone' : presence };
const line = (over: Partial<SnapshotLineFacts> = {}): SnapshotLineFacts => ({
    ingredientId: 'l-root',
    isUserEntered: false,
    ...over,
});

describe('decideRestoreLine — the binding still stands', () => {
    it.each<[string, SnapshotLineFacts, IngredientLineIdentity, RestoreLineDecision]>([
        [
            'a live bound food is restored exactly',
            line({ ingredientName: 'Beef brisket' }),
            bound(ROOT, 'present', 'Beef brisket'),
            { kind: 'reuse', lookupId: 'l-root' },
        ],
        [
            'a live variant is restored exactly',
            line({ ingredientId: 'l-variant', ingredientName: 'Flat-cut brisket' }),
            bound(VARIANT, 'present', 'Flat-cut brisket'),
            { kind: 'reuse', lookupId: 'l-variant' },
        ],
        [
            '⛔ a withdrawn food comes back UNBOUND under its frozen name: no stand-in is picked for the cook',
            line({ ingredientName: 'Beef brisket' }),
            bound(ROOT, 'withdrawn', 'Beef brisket'),
            { kind: 'declare', name: canonical('Beef brisket'), isWholeLine: false },
        ],
        [
            '⛔ a food food no longer shows comes back UNBOUND under its frozen name',
            line({ ingredientName: 'Beef brisket' }),
            bound(ROOT, 'gone'),
            { kind: 'declare', name: canonical('Beef brisket'), isWholeLine: false },
        ],
        [
            '⛔ a gone food with NO frozen name keeps its binding, which renders honestly as removed',
            line(),
            bound(ROOT, 'gone'),
            { kind: 'reuse', lookupId: 'l-root' },
        ],
        [
            'a food that could not be asked about keeps its binding — an outage is not evidence it is gone',
            line({ ingredientName: 'Beef brisket' }),
            bound(ROOT, 'unreachable'),
            { kind: 'reuse', lookupId: 'l-root' },
        ],
        [
            'a declared line is restored exactly',
            line({ ingredientId: 'l-unresolved', ingredientName: 'Yuzu kosho', isUserEntered: true }),
            bound(unresolved('author_declared'), 'unbound', 'Yuzu kosho'),
            { kind: 'reuse', lookupId: 'l-unresolved' },
        ],
        [
            'any other unresolved line is restored as it was: what the version defined, not a fresh resolution',
            line({ ingredientId: 'l-unresolved' }),
            bound(unresolved('no_source_has_it'), 'unbound', 'Yuzu kosho'),
            { kind: 'reuse', lookupId: 'l-unresolved' },
        ],
    ])('%s', (_case, snapshotLine, identity, expected) => {
        expect(decideRestoreLine(snapshotLine, identity)).toStrictEqual(expected);
    });
});

describe('decideRestoreLine — the binding is gone', () => {
    it.each<[string, SnapshotLineFacts, RestoreLineDecision]>([
        [
            'a declared line is declared again under its frozen name',
            line({ ingredientName: 'Yuzu kosho', isUserEntered: true }),
            { kind: 'declare', name: canonical('Yuzu kosho'), isWholeLine: false },
        ],
        [
            '⛔ any other line comes back unbound under its frozen name, never resolved to another food',
            line({ ingredientName: 'Beef brisket' }),
            { kind: 'declare', name: canonical('Beef brisket'), isWholeLine: false },
        ],
        ['⛔ a line with no binding and no name cannot be restored', line(), { kind: 'unrestorable' }],
        [
            '⛔ a frozen name with no visible content counts as no name',
            line({ ingredientName: '   ' }),
            { kind: 'unrestorable' },
        ],
    ])('%s', (_case, snapshotLine, expected) => {
        expect(decideRestoreLine(snapshotLine, undefined)).toStrictEqual(expected);
    });
});

describe('decideRestoreLine — a line that was kept whole', () => {
    it.each<[string, IngredientLineIdentity | undefined]>([
        ['its binding is gone', undefined],
        ['its food is gone', bound(ROOT, 'gone')],
    ])('⛔ declares it again with its mark when %s', (_case, identity) => {
        expect(decideRestoreLine(line({ ingredientName: 'For the sauce', isWholeLine: true }), identity)).toStrictEqual(
            {
                kind: 'declare',
                name: canonical('For the sauce'),
                isWholeLine: true,
            },
        );
    });
});
