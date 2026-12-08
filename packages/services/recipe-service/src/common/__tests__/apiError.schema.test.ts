/**
 * THE ERROR CONTRACT'S SCHEMA PROPERTIES — the envelope, the published code set, and the typed union's
 * relationship to both.
 *
 * ── HOW THIS FILE DIVIDES WORK WITH ITS TWO SIBLINGS ──
 *
 * Three suites cover the error contract and each owns a different question, so none of them is redundant:
 *
 *  - **THIS FILE — is the CONTRACT internally coherent?** Is every domain code publishable? Is the typed union a
 *    refinement of the envelope rather than a rival shape? Does an unknown code still parse permissively? These
 *    are properties of the zod alone, provable with no HTTP and no filter.
 *  - **`filters/__tests__/apiException.filter.test.ts` — does the FILTER write that contract?** Status mapping,
 *    the no-passthrough guarantee per input shape, the message-leak rule.
 *  - **`errorContractLockstep.test.ts` — do the SERVER and CLIENT agree?** The filter's real output replayed
 *    into the real client. That is the only one that fails when a change moves one half and not the other.
 *
 * ⚠️ Nothing here asserts a multi-shape union (Nest's `{ statusCode, message, error? }`, `nestjs-zod`'s
 * validation body, a bare string `429`) on purpose: the filter is the sole author of the envelope, so those shapes
 * are not on the wire, and `apiError.schema.ts` says why a union describing them is refused.
 */
import { RecipeErrorCode } from '@kitchensink/recipe-core';
import { ACCOUNT_SUSPENDED_CODE } from '@kitchensink/clerk-verify';
import { describe, expect, it } from 'vitest';

import {
    apiErrorSchema,
    recipeApiErrorSchema,
    recipeErrorCodeSchema,
    IDENTITY_SYNC_PENDING_CODE,
    INVALID_VISIBILITY_REASONS,
    FORBIDDEN_REASONS,
} from '../apiError.schema.js';
import { codeForStatus, RECIPE_ERROR_STATUS } from '../apiError.js';

/** Every code the contract publishes. */
const PUBLISHED: readonly string[] = recipeErrorCodeSchema.options;

/** A `details` value that satisfies the arm for each code that promises one. */
const DETAILS_BY_CODE: Readonly<Record<string, Record<string, unknown>>> = {
    VERSION_CONFLICT: {
        currentVersion: 7,
        conflictingVersion: 5,
        server: {
            versionNumber: 7,
            updatedAt: '2026-08-12T10:00:00.000Z',
            snapshot: {
                version: 7,
                title: 'T',
                description: '',
                steps: [],
                ingredients: [],
                servings: 1,
                prepTimeMinutes: 0,
                cookTimeMinutes: 0,
            },
        },
    },
    PULL_DRIFT: { diff: { added: [], removed: [], unchanged: [] } },
    VALIDATION_FAILED: { fields: ['title: Too small'] },
    COLLECTION_LIMIT_REACHED: { limit: 50 },
    MAX_PHOTOS_EXCEEDED: { limit: 10 },
    VERSION_LINE_UNRESTORABLE: { positions: [2] },
    PUBLISH_REQUIREMENTS_UNMET: { missing: ['cuisine'] },
    IMPORT_QUOTA_EXCEEDED: { resetsAt: '2026-10-27T03:30:00.000Z' },
    IMPORT_CURSOR_MOVED: { cursorOrdinal: 4 },
    IMPORT_ITEM_ALREADY_SAVED: { ordinal: 4 },
    PRIVATE_SLOTS_FULL: { used: 50, limit: 50 },
    HOLD_CLEAR_CONFLICT: { reason: 'HOLD_NOT_SET' },
    PRIVATE_FOODS_ON_PUBLIC_RECIPE: { lines: [{ sortOrder: 1, foodId: 'f-1' }] },
    IMPORT_ITEM_LOCKED: { ordinal: 4, stage: 'parsing' },
};

/** A minimal valid body for a published code. */
function bodyFor(code: string): Record<string, unknown> {
    const details = DETAILS_BY_CODE[code];

    return details === undefined ? { code, message: 'a message' } : { code, message: 'a message', details };
}

describe('the published code set and the DOMAIN code set cannot disagree', () => {
    /**
     * THE SUBSET ASSERTION, discovered from `recipe-core` rather than from a hand-copied list.
     *
     * `RecipeErrorCode` is the DOMAIN's (what a thrown `RecipeError` may carry) and `recipeErrorCodeSchema` is the
     * WIRE's (a superset, including codes that are not domain errors at all). Neither is derivable from the other,
     * so both exist — but a domain code the wire does not publish is a body the filter WILL emit and no consumer
     * can narrow, which is silent degradation. Iterating `Object.values(RecipeErrorCode)` is what makes a code
     * added to the domain fail here instead.
     */
    it('publishes every recipe-domain code', () => {
        const unpublished = Object.values(RecipeErrorCode).filter((code) => !PUBLISHED.includes(code));

        expect(unpublished).toStrictEqual([]);
    });

    // Non-vacuity in the other direction, and the record of WHY the wire set is bigger: these are real failures
    // with no domain error behind them. If this ever became empty, the two sets would have collapsed into one and
    // the superset reasoning would need re-examining rather than silently holding.
    it('also publishes codes that are NOT domain errors, which is why it is a superset', () => {
        const domain: readonly string[] = Object.values(RecipeErrorCode);
        const wireOnly = PUBLISHED.filter((code) => !domain.includes(code));

        expect(wireOnly).toContain('VALIDATION_FAILED');
        expect(wireOnly).toContain('UNAUTHORIZED');
        expect(wireOnly).toContain('NOT_READY');
        expect(wireOnly.length).toBeGreaterThan(5);
    });

    // The middleware raises the sync-race 401 from `recipe-core`'s constant while the union spells it as a
    // literal. Two spellings of one string is exactly the drift this asserts away.
    it('spells IDENTITY_SYNC_PENDING identically in recipe-core and in the published enum', () => {
        expect(IDENTITY_SYNC_PENDING_CODE).toBe(recipeErrorCodeSchema.enum.IDENTITY_SYNC_PENDING);
    });

    // A code with no status cannot be served, so the table must be total over the published set. TypeScript
    // already enforces this at compile time; asserting it too catches a `Record` widened to `string`.
    it('assigns a status to every published code', () => {
        const unmapped = PUBLISHED.filter(
            (code) => typeof RECIPE_ERROR_STATUS[code as keyof typeof RECIPE_ERROR_STATUS] !== 'number',
        );

        expect(unmapped).toStrictEqual([]);
    });
});

describe('the typed union REFINES the envelope, and is not a second shape', () => {
    /**
     * The property that makes the two-layer read safe: a consumer parses with the envelope first, then narrows.
     * If a narrowed body were not also a valid envelope body, that sequence would be incoherent — the second
     * parse could accept something the first rejected.
     */
    it.each(recipeErrorCodeSchema.options)('a valid %s body satisfies BOTH schemas', (code) => {
        const body = bodyFor(code);

        expect(recipeApiErrorSchema.safeParse(body).success, `typed: ${JSON.stringify(body)}`).toBe(true);
        expect(apiErrorSchema.safeParse(body).success, `envelope: ${JSON.stringify(body)}`).toBe(true);
    });

    /**
     * `details` is REQUIRED on the arms whose code promises one, and this is the assertion that keeps the promise
     * meaningful. A body that dropped `details.currentVersion` must FAIL the typed parse — surfacing at the
     * boundary, naming the field — rather than handing a caller an `undefined` that surfaces three layers deeper.
     */
    it.each(Object.keys(DETAILS_BY_CODE))('%s REJECTS a body with no details', (code) => {
        expect(recipeApiErrorSchema.safeParse({ code, message: 'a message' }).success).toBe(false);
    });

    it('VERSION_CONFLICT rejects details missing the 3-way-merge snapshot, not just missing details', () => {
        const body = { code: 'VERSION_CONFLICT', message: 'x', details: { currentVersion: 7, conflictingVersion: 5 } };

        expect(recipeApiErrorSchema.safeParse(body).success).toBe(false);
    });

    it('VERSION_CONFLICT’s details are recipe-core’s, so the snapshots arrive typed rather than as unknown', () => {
        const parsed = recipeApiErrorSchema.safeParse(bodyFor('VERSION_CONFLICT'));

        expect(parsed.success).toBe(true);

        if (parsed.success && parsed.data.code === 'VERSION_CONFLICT') {
            // Reached without a cast or optional chaining — which is the whole value of composing the real schema.
            expect(parsed.data.details.server.snapshot.title).toBe('T');
            expect(parsed.data.details.currentVersion).toBe(7);
        }
    });
});

describe('forward compatibility — a deployed service may run ahead of a released client', () => {
    it('the envelope accepts a code this build has never been taught', () => {
        expect(apiErrorSchema.safeParse({ code: 'A_CODE_FROM_A_LATER_DEPLOY', message: 'x' }).success).toBe(true);
    });

    it('the typed union REJECTS it, so a consumer degrades by status instead of inventing a meaning', () => {
        expect(recipeApiErrorSchema.safeParse({ code: 'A_CODE_FROM_A_LATER_DEPLOY', message: 'x' }).success).toBe(
            false,
        );
    });

    it('an unknown FIELD is passed through rather than stripped, on the envelope and on a typed arm', () => {
        expect(apiErrorSchema.parse({ code: 'X', message: 'y', addedLater: 1 })['addedLater']).toBe(1);

        const parsed = recipeApiErrorSchema.parse({ ...bodyFor('NOT_OWNER'), addedLater: 1 });

        expect((parsed as unknown as Record<string, unknown>)['addedLater']).toBe(1);
    });

    // Non-vacuity for the whole file: a schema loosened to `z.unknown()` would satisfy everything above.
    it('REJECTS bodies that are not the envelope at all', () => {
        for (const invalid of [{}, { code: 404 }, { message: 'no code' }, null, 42, 'a bare string', []]) {
            expect(apiErrorSchema.safeParse(invalid).success, JSON.stringify(invalid)).toBe(false);
        }
    });
});

describe('PUBLISH_REQUIREMENTS_UNMET — a write that would publish a recipe missing what Publish needs (owner rulings 2026-10-13)', () => {
    it('is a 400, the status of its policy sibling INVALID_VISIBILITY', () => {
        expect(RECIPE_ERROR_STATUS.PUBLISH_REQUIREMENTS_UNMET).toBe(400);
        expect(RECIPE_ERROR_STATUS.PUBLISH_REQUIREMENTS_UNMET).toBe(RECIPE_ERROR_STATUS.INVALID_VISIBILITY);
    });

    it('promises details naming every missing requirement, at least one, from the published vocabulary', () => {
        const body = (details?: unknown) => ({
            code: 'PUBLISH_REQUIREMENTS_UNMET',
            message: 'a message',
            ...(details === undefined ? {} : { details }),
        });

        expect(recipeApiErrorSchema.safeParse(body({ missing: ['cuisine', 'steps'] })).success).toBe(true);
        expect(recipeApiErrorSchema.safeParse(body()).success).toBe(false);
        expect(recipeApiErrorSchema.safeParse(body({ missing: [] })).success).toBe(false);
        expect(recipeApiErrorSchema.safeParse(body({ missing: ['photos'] })).success).toBe(false);
    });
});

describe('IMPORT_QUOTA_EXCEEDED — the daily import allowance is spent (004 FR-022)', () => {
    const body = (details?: unknown) => ({
        code: 'IMPORT_QUOTA_EXCEEDED',
        message: 'a message',
        ...(details === undefined ? {} : { details }),
    });

    it('is a 429, the status a client already reads as "slow down" (and the distinct code is how it tells this apart)', () => {
        expect(RECIPE_ERROR_STATUS.IMPORT_QUOTA_EXCEEDED).toBe(429);
        expect(RECIPE_ERROR_STATUS.IMPORT_QUOTA_EXCEEDED).toBe(RECIPE_ERROR_STATUS.TOO_MANY_REQUESTS);
    });

    it('REQUIRES details.resetsAt, an ISO instant — FR-022 says the refusal carries when the allowance reopens', () => {
        expect(recipeApiErrorSchema.safeParse(body({ resetsAt: '2026-10-27T03:30:00.000Z' })).success).toBe(true);
        expect(recipeApiErrorSchema.safeParse(body()).success).toBe(false);
        expect(recipeApiErrorSchema.safeParse(body({})).success).toBe(false);
        expect(recipeApiErrorSchema.safeParse(body({ resetsAt: 'tomorrow' })).success).toBe(false);
        expect(recipeApiErrorSchema.safeParse(body({ resetsAt: 1798342200000 })).success).toBe(false);
    });
});

describe('VERSION_LINE_UNRESTORABLE — a restore that would silently drop a line (plan 002 R52)', () => {
    it('is a 409 whose details name the snapshot positions that cannot be restored', () => {
        expect(RECIPE_ERROR_STATUS.VERSION_LINE_UNRESTORABLE).toBe(409);
        expect(
            recipeApiErrorSchema.safeParse({
                code: 'VERSION_LINE_UNRESTORABLE',
                message: 'a message',
                details: { positions: [0, 2] },
            }).success,
        ).toBe(true);
        expect(
            recipeApiErrorSchema.safeParse({ code: 'VERSION_LINE_UNRESTORABLE', message: 'a message' }).success,
        ).toBe(false);
    });
});

/**
 * The resolve relay's two codes left with it (plan 002 S7): the apps meet food's own refusals, so no recipe route sends
 * either. `SOURCE_UNAVAILABLE` stays, because `ingredientRebind.service.ts` and the food gateways still send it.
 */
describe('a code no route sends is not published', () => {
    it.each(['SOURCE_BUSY', 'REQUESTER_LIMIT_REACHED'])('%s is absent from the enum and the typed union', (code) => {
        expect(PUBLISHED).not.toContain(code);
        expect(recipeApiErrorSchema.safeParse({ code, message: 'a message' }).success).toBe(false);
    });

    it('still publishes SOURCE_UNAVAILABLE, which the food gateways send', () => {
        expect(PUBLISHED).toContain('SOURCE_UNAVAILABLE');
    });
});

describe('codeForStatus — the code for a failure that arrived with none', () => {
    it.each([
        [401, 'UNAUTHORIZED'],
        [403, 'FORBIDDEN'],
        [404, 'NOT_FOUND'],
        [413, 'PAYLOAD_TOO_LARGE'],
        [429, 'TOO_MANY_REQUESTS'],
        [500, 'INTERNAL_ERROR'],
    ])('maps %i to the PUBLISHED code %s, so the body stays narrowable', (status, code) => {
        expect(codeForStatus(status)).toBe(code);
        expect(PUBLISHED).toContain(code);
    });

    /**
     * The deliberate other half: these statuses get a stable code that is NOT published, so the typed union
     * rejects it and a consumer maps by status — which is correct, because the status IS the whole signal. See
     * `apiError.ts`'s `STATUS_CODE` for the reasoning; pinned here so the boundary cannot move silently.
     */
    it.each([
        [400, 'BAD_REQUEST'],
        [409, 'CONFLICT'],
        [410, 'GONE'],
        [422, 'UNPROCESSABLE_ENTITY'],
        [423, 'LOCKED'],
        [503, 'SERVICE_UNAVAILABLE'],
    ])('maps %i to the UNPUBLISHED code %s, so a consumer falls back to the status', (status, code) => {
        expect(codeForStatus(status)).toBe(code);
        expect(PUBLISHED).not.toContain(code);
    });

    it('is deterministic and leaks nothing for a status it has never seen', () => {
        expect(codeForStatus(418)).toBe('HTTP_418');
        expect(codeForStatus(599)).toBe('HTTP_599');
    });
});

describe('the bulk import codes (ADR-0072)', () => {
    const body = (code: string, details?: unknown) => ({
        code,
        message: 'a message',
        ...(details === undefined ? {} : { details }),
    });

    it('IMPORT_ID_IN_USE is a 409, a bare code: the client-minted id is already an import with other choices (a replay is not)', () => {
        expect(RECIPE_ERROR_STATUS.IMPORT_ID_IN_USE).toBe(409);
        expect(recipeApiErrorSchema.safeParse(body('IMPORT_ID_IN_USE')).success).toBe(true);
    });

    it('IMPORT_STORAGE_FULL is a 409, a bare code: the cook holds as many unpaid bytes as one cook may', () => {
        expect(RECIPE_ERROR_STATUS.IMPORT_STORAGE_FULL).toBe(409);
        expect(recipeApiErrorSchema.safeParse(body('IMPORT_STORAGE_FULL')).success).toBe(true);
    });

    it("IMPORT_NOT_FOUND is a 404, a bare code: a stranger's import and a missing one are ONE answer", () => {
        expect(RECIPE_ERROR_STATUS.IMPORT_NOT_FOUND).toBe(404);
        expect(recipeApiErrorSchema.safeParse(body('IMPORT_NOT_FOUND')).success).toBe(true);
    });

    describe('IMPORT_CURSOR_MOVED — another device moved the wizard', () => {
        it('is a 409', () => {
            expect(RECIPE_ERROR_STATUS.IMPORT_CURSOR_MOVED).toBe(409);
        });

        it('REQUIRES details.cursorOrdinal: where the cursor is now, or null when it is done', () => {
            expect(recipeApiErrorSchema.safeParse(body('IMPORT_CURSOR_MOVED', { cursorOrdinal: 7 })).success).toBe(
                true,
            );
            expect(recipeApiErrorSchema.safeParse(body('IMPORT_CURSOR_MOVED', { cursorOrdinal: null })).success).toBe(
                true,
            );
            expect(recipeApiErrorSchema.safeParse(body('IMPORT_CURSOR_MOVED')).success).toBe(false);
            expect(recipeApiErrorSchema.safeParse(body('IMPORT_CURSOR_MOVED', {})).success).toBe(false);
            expect(recipeApiErrorSchema.safeParse(body('IMPORT_CURSOR_MOVED', { cursorOrdinal: -1 })).success).toBe(
                false,
            );
            expect(recipeApiErrorSchema.safeParse(body('IMPORT_CURSOR_MOVED', { cursorOrdinal: 1.5 })).success).toBe(
                false,
            );
        });
    });

    describe('IMPORT_ITEM_LOCKED — a different recipe for an item past `received` is refused', () => {
        it('is a 409', () => {
            expect(RECIPE_ERROR_STATUS.IMPORT_ITEM_LOCKED).toBe(409);
        });

        it('REQUIRES details.ordinal and details.stage, the item and where it stands', () => {
            expect(
                recipeApiErrorSchema.safeParse(body('IMPORT_ITEM_LOCKED', { ordinal: 2, stage: 'matched' })).success,
            ).toBe(true);
            expect(recipeApiErrorSchema.safeParse(body('IMPORT_ITEM_LOCKED')).success).toBe(false);
            expect(recipeApiErrorSchema.safeParse(body('IMPORT_ITEM_LOCKED', { ordinal: 2 })).success).toBe(false);
            expect(
                recipeApiErrorSchema.safeParse(body('IMPORT_ITEM_LOCKED', { ordinal: 2, stage: 'saved' })).success,
            ).toBe(false);
        });
    });

    describe('IMPORT_ITEM_ALREADY_SAVED — the recipe was saved once and is not saved again', () => {
        it('is a 409', () => {
            expect(RECIPE_ERROR_STATUS.IMPORT_ITEM_ALREADY_SAVED).toBe(409);
        });

        it('REQUIRES details.ordinal, the item that is already saved', () => {
            expect(recipeApiErrorSchema.safeParse(body('IMPORT_ITEM_ALREADY_SAVED', { ordinal: 0 })).success).toBe(
                true,
            );
            expect(recipeApiErrorSchema.safeParse(body('IMPORT_ITEM_ALREADY_SAVED')).success).toBe(false);
            expect(recipeApiErrorSchema.safeParse(body('IMPORT_ITEM_ALREADY_SAVED', { ordinal: null })).success).toBe(
                false,
            );
        });
    });

    describe('PRIVATE_FOODS_ON_PUBLIC_RECIPE — a public recipe holds a private food (ADR-0029 section 4)', () => {
        it('is a 400 beside PUBLISH_REQUIREMENTS_UNMET, NOT a 409: a 409 is a version conflict to the outbox', () => {
            expect(RECIPE_ERROR_STATUS.PRIVATE_FOODS_ON_PUBLIC_RECIPE).toBe(400);
        });

        it('REQUIRES at least one line, each with a position and a food id', () => {
            const parse = (details?: Record<string, unknown>) =>
                recipeApiErrorSchema.safeParse(body('PRIVATE_FOODS_ON_PUBLIC_RECIPE', details)).success;

            expect(parse({ lines: [{ sortOrder: 0, foodId: 'f-1' }] })).toBe(true);
            expect(parse({ lines: [] })).toBe(false);
            expect(parse({ lines: [{ sortOrder: 0 }] })).toBe(false);
            expect(parse({ lines: [{ foodId: 'f-1' }] })).toBe(false);
            expect(parse()).toBe(false);
        });
    });

    describe('PRIVATE_SLOTS_FULL — a free cook has no private slot left (ADR-0073)', () => {
        it('is a 403, NOT a 409: an installed client reads an unknown 409 as a version conflict', () => {
            expect(RECIPE_ERROR_STATUS.PRIVATE_SLOTS_FULL).toBe(403);
        });

        it('REQUIRES details.used (a non-negative integer) and details.limit (a positive integer)', () => {
            const parse = (details?: Record<string, unknown>) =>
                recipeApiErrorSchema.safeParse(body('PRIVATE_SLOTS_FULL', details)).success;

            expect(parse({ used: 50, limit: 50 })).toBe(true);
            // A downgraded cook holds more than the limit; `used` states the truth rather than clamping to it.
            expect(parse({ used: 60, limit: 50 })).toBe(true);
            expect(parse()).toBe(false);
            expect(parse({})).toBe(false);
            expect(parse({ used: 50 })).toBe(false);
            expect(parse({ limit: 50 })).toBe(false);
            expect(parse({ used: -1, limit: 50 })).toBe(false);
            expect(parse({ used: 1.5, limit: 50 })).toBe(false);
            expect(parse({ used: 50, limit: 0 })).toBe(false);
            expect(parse({ used: '50', limit: 50 })).toBe(false);
        });
    });
});

describe('INVALID_VISIBILITY publishes the reasons a client branches on', () => {
    const parse = (details?: Record<string, unknown>) =>
        recipeApiErrorSchema.safeParse({
            code: 'INVALID_VISIBILITY',
            message: 'a message',
            ...(details === undefined ? {} : { details }),
        }).success;

    it('publishes exactly the six reasons the visibility rules answer with', () => {
        expect([...INVALID_VISIBILITY_REASONS].sort()).toEqual([
            'API_WRITER_CONFIRMATION_FORBIDDEN',
            'FROM_PERSON_PRIVATE_ONLY',
            'PUBLIC_CONFIRMATION_REQUIRED',
            'SOURCE_CONFLICT',
            'SOURCE_CORRECTED',
            'STATEMENT_REQUIRED',
        ]);
    });

    it('accepts each published reason, a plain refusal with no reason, and extra detail keys', () => {
        for (const reason of INVALID_VISIBILITY_REASONS) {
            expect(parse({ reason, visibility: 'public' })).toBe(true);
        }

        expect(parse()).toBe(true);
        expect(parse({ visibility: 'public', sourceType: 'user_created' })).toBe(true);
    });

    it('refuses a reason that is not published, so a client cannot branch on a spelling the server never sends', () => {
        expect(parse({ reason: 'SOMETHING_ELSE' })).toBe(false);
        expect(parse({ reason: 7 })).toBe(false);
    });
});

describe('ACCOUNT_SUSPENDED is a published recipe error code (ADR-0081)', () => {
    // The schema file may import only zod, so it SPELLS the code. This keeps the spelling equal to the one the shared
    // verifier's adopters answer with.
    it('spells the code the shared verifier answers with, and has a typed arm for it', () => {
        expect(recipeErrorCodeSchema.enum.ACCOUNT_SUSPENDED).toBe(ACCOUNT_SUSPENDED_CODE);
        expect(
            recipeApiErrorSchema.safeParse({ code: ACCOUNT_SUSPENDED_CODE, message: 'Account is suspended' }).success,
        ).toBe(true);
    });
});

describe('FORBIDDEN publishes the reason a client branches on', () => {
    const parse = (details?: Record<string, unknown>) =>
        recipeApiErrorSchema.safeParse({
            code: 'FORBIDDEN',
            message: 'a message',
            ...(details === undefined ? {} : { details }),
        }).success;

    it('publishes exactly the one reason the lock answers with', () => {
        expect([...FORBIDDEN_REASONS]).toEqual(['SOURCE_LOCKED']);
    });

    it('accepts the reason, a plain refusal with no reason, and other detail keys', () => {
        expect(parse({ reason: 'SOURCE_LOCKED' })).toBe(true);
        expect(parse()).toBe(true);
        expect(parse({ requiredScope: 'recipes:source:correct' })).toBe(true);
    });

    it('refuses a reason that is not published', () => {
        expect(parse({ reason: 'SOMETHING_ELSE' })).toBe(false);
        expect(parse({ reason: 7 })).toBe(false);
    });
});
