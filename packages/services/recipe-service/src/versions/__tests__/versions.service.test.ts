/**
 * T031-test — unit tests for {@link VersionsService} over a fake {@link VersionsDal} and a fake
 * {@link PendingArchivesDal} (the archive outbox).
 *
 * Pins the service's responsibilities AS SHIPPED post-T130:
 *   1. **Snapshot write** — persistence row → the `RecipeVersion` wire contract (ISO `createdAt`).
 *   2. **Retention enqueue** — after a write, each version beyond the newest 10 is recorded in the
 *      `recipe_version_pending_archives` outbox (one idempotent row per version, keyed for the worker).
 *   3. **No prune, no S3** — the version row is NEVER deleted here (it is the payload the async retry
 *      replays), and the save NEVER writes S3 or fails on an outbox error — the version-archive worker
 *      archives-then-prunes out of band.
 *
 * No database, no S3, no SQS are involved: the DAL is a `vi.fn()` fake and the outbox is a fake whose
 * `enqueue` calls are asserted.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Mock } from 'vitest';
import { VersionsService } from '../versions.service.js';
import type { RecipeMediaKeysDal } from '../../media/recipeMediaKeys.dal.js';
import type { VersionsDal } from '../dal/versions.dal.js';
import type { PendingArchivesDal, EnqueueArchiveInput } from '../dal/pendingArchives.dal.js';
import type { VersionArchiveReader } from '../versionArchive.storage.js';
import type { VersionLineRestorer } from '../versionLine.restorer.js';
import type { RecipesService } from '../../recipes/recipes.service.js';
import type { Principal } from '../../auth/principal.js';
import { makeVersionRow } from '../../__fixtures__/index.js';
import { notOwner, recipeNotFound, versionLineUnrestorable } from '../../recipes/recipe.error.js';
import { RecipeErrorCode, type RecipeSnapshot, parseMediaKey } from '@kitchensink/recipe-core';
import type { RecipeVersionRow } from '../../database/schema/index.js';
import { FAKE_TX } from '../../recipes/__fixtures__/recipesDal.fixture.js';
import type { RecipeTx } from '../../database/unitOfWork.js';

const SNAPSHOT: RecipeSnapshot = {
    version: 1,
    title: 'Soup',
    description: '',
    steps: [],
    ingredients: [],
    servings: 2,
    prepTimeMinutes: 5,
    cookTimeMinutes: 10,
};

/**
 * A stub of the FR-007b-i archive outbox — the surface {@link VersionsService} now depends on in place
 * of an S3 client (T130). Typed to the real {@link PendingArchivesDal} method signature so the double
 * drifts from the contract at compile time rather than silently.
 */
interface FakePendingArchives {
    enqueueMany: Mock<(inputs: readonly EnqueueArchiveInput[], tx: RecipeTx) => Promise<unknown>>;
}

function fakePendingArchives(): FakePendingArchives {
    return { enqueueMany: vi.fn().mockResolvedValue([{ id: 'pa-1' }]) };
}

function fakeDal(overrides: Partial<VersionsDal> = {}): VersionsDal {
    return {
        createSnapshot: vi.fn(),
        listByRecipe: vi.fn(),
        findByRecipeAndVersion: vi.fn(),
        findVersionsBeyondRetention: vi.fn().mockResolvedValue([]),
        deleteById: vi.fn().mockResolvedValue(undefined),
        ...overrides,
    } as unknown as VersionsDal;
}

/** The recipes service is unused by the snapshot/retention paths under test. */
const NOOP_RECIPES = {} as unknown as RecipesService;

/** A version-archive reader that finds nothing (the default — DB-hit paths never consult S3). Override per test. */
function noArchive(read: ReturnType<typeof vi.fn> = vi.fn().mockResolvedValue(undefined)): VersionArchiveReader {
    return { read } as unknown as VersionArchiveReader;
}

/** The lines a restore writes, as the fake restorer returns them: the snapshot's lines under a restored binding. */
const RESTORED_LINES = [
    { ingredientId: 'restored-lookup', quantity: { kind: 'exact', value: 2 }, unit: 'cup', displayText: 'sifted' },
];

/** A line restorer that answers {@link RESTORED_LINES}. Its own policy is pinned by `versionLine.restorer.test.ts`. */
function fakeLineRestorer(restoreLines = vi.fn().mockResolvedValue(RESTORED_LINES)): VersionLineRestorer {
    return { restoreLines } as unknown as VersionLineRestorer;
}

/** The restorer every construction below shares unless a test builds its own. */
let lineRestorer = fakeLineRestorer();

beforeEach(() => {
    lineRestorer = fakeLineRestorer();
});

const OWNER_KEY = parseMediaKey('6f1c2b7a-3d4e-4f5a-9b6c-7d8e9f0a1b2c');
const RECIPE_KEY = parseMediaKey('0a9b8c7d-6e5f-4a3b-8c2d-1e0f9a8b7c6d');

/** A media-keys reader that answers the two fixed keys. */
function fakeMediaKeys(
    findByRecipe = vi.fn().mockResolvedValue({ ownerKey: OWNER_KEY, recipeKey: RECIPE_KEY }),
): Pick<RecipeMediaKeysDal, 'findByRecipe'> {
    return { findByRecipe };
}

function makeService(dal: VersionsDal, pending: FakePendingArchives = fakePendingArchives()): VersionsService {
    return new VersionsService(
        dal,
        NOOP_RECIPES,
        pending as unknown as PendingArchivesDal,
        noArchive(),
        lineRestorer,
        fakeMediaKeys(),
    );
}

describe('VersionsService.createSnapshot', () => {
    let pending: FakePendingArchives;

    beforeEach(() => {
        pending = fakePendingArchives();
    });

    it('writes the snapshot via the DAL and maps the row to the RecipeVersion wire contract', async () => {
        const row = makeVersionRow({ id: 'v-1', recipeId: 'r-1', versionNumber: 4, baseVersion: 3 });
        const dal = fakeDal({ createSnapshot: vi.fn().mockResolvedValue(row) });
        const service = makeService(dal, pending);

        const result = await service.createSnapshot(
            {
                recipeId: 'r-1',
                versionNumber: 4,
                snapshot: SNAPSHOT,
                createdBy: 'owner-1',
                baseVersion: 3,
            },
            FAKE_TX,
        );

        expect(dal.createSnapshot).toHaveBeenCalledWith(
            expect.objectContaining({ recipeId: 'r-1', versionNumber: 4, createdBy: 'owner-1', baseVersion: 3 }),
            FAKE_TX,
        );
        expect(result).toMatchObject({ id: 'v-1', recipeId: 'r-1', versionNumber: 4, baseVersion: 3 });
        expect(typeof result.createdAt).toBe('string');
    });

    it('enqueues nothing when the recipe is at or under the retention limit', async () => {
        const dal = fakeDal({
            createSnapshot: vi.fn().mockResolvedValue(makeVersionRow()),
            findVersionsBeyondRetention: vi.fn().mockResolvedValue([]),
        });

        await makeService(dal, pending).createSnapshot(
            {
                recipeId: 'r-1',
                versionNumber: 1,
                snapshot: SNAPSHOT,
                createdBy: 'owner-1',
            },
            FAKE_TX,
        );

        expect(dal.findVersionsBeyondRetention).toHaveBeenCalledWith('r-1', FAKE_TX);
        // ⚠️ CALLED, with an EMPTY list — not "not called". The batched write owns the empty case (it
        // issues no statement), so the service asks unconditionally and the DAL decides. Asserting
        // "not called" here would pin a decision that no longer lives in this class.
        expect(pending.enqueueMany).toHaveBeenCalledWith([], FAKE_TX);
        expect(dal.deleteById).not.toHaveBeenCalled();
    });

    it('enqueues one outbox row per over-retention version, keyed for the archive worker', async () => {
        const overflow: RecipeVersionRow[] = [
            makeVersionRow({ id: 'old-2', recipeId: 'r-1', versionNumber: 2 }),
            makeVersionRow({ id: 'old-1', recipeId: 'r-1', versionNumber: 1 }),
        ];
        const dal = fakeDal({
            createSnapshot: vi.fn().mockResolvedValue(makeVersionRow({ recipeId: 'r-1', versionNumber: 12 })),
            findVersionsBeyondRetention: vi.fn().mockResolvedValue(overflow),
        });

        await makeService(dal, pending).createSnapshot(
            {
                recipeId: 'r-1',
                versionNumber: 12,
                snapshot: SNAPSHOT,
                createdBy: 'owner-1',
            },
            FAKE_TX,
        );

        // The row carries versionNumber because that is what the archive object is KEYED by (ARCH-BE-3)
        // — the worker builds `versionArchiveKeyUnder` from it without re-reading the version row.
        // ONE call carrying every over-retention version, in the same transaction as the version row —
        // the Outbox contract: the record of the debt commits with the row that incurs it.
        expect(pending.enqueueMany).toHaveBeenCalledTimes(1);
        expect(pending.enqueueMany).toHaveBeenCalledWith(
            [
                { recipeVersionId: 'old-2', recipeId: 'r-1', versionNumber: 2 },
                { recipeVersionId: 'old-1', recipeId: 'r-1', versionNumber: 1 },
            ],
            FAKE_TX,
        );
    });

    it('NEVER prunes the version row itself — the payload must outlive the save (FR-007b-i)', async () => {
        const dal = fakeDal({
            createSnapshot: vi.fn().mockResolvedValue(makeVersionRow({ recipeId: 'r-1', versionNumber: 12 })),
            findVersionsBeyondRetention: vi
                .fn()
                .mockResolvedValue([makeVersionRow({ id: 'old-1', recipeId: 'r-1', versionNumber: 1 })]),
            deleteById: vi.fn(),
        });

        await makeService(dal, pending).createSnapshot(
            {
                recipeId: 'r-1',
                versionNumber: 12,
                snapshot: SNAPSHOT,
                createdBy: 'owner-1',
            },
            FAKE_TX,
        );

        // THE load-bearing assertion of the cutover. The outbox row is ON DELETE CASCADE on the version
        // row, so pruning here would delete the record of the debt AND the snapshot the retry replays —
        // losing the archive with no trace. Only the worker prunes, and only after S3 confirms.
        expect(dal.deleteById).not.toHaveBeenCalled();
    });

    it('⛔ FAILS the save when the outbox write fails — the debt commits with the row that incurs it', async () => {
        // ⚠️ REWRITTEN (owner ruling 2026-09-06). This asserted the opposite: that an outbox failure was
        // swallowed so the save still succeeded, on FR-007b-i's "a save MUST succeed independently of the
        // S3 version-archive write". That requirement binds the S3 WRITE, and still does — the outbox row
        // is Postgres, and it is now written in the save's own transaction.
        //
        // The swallow's stated safety net was that "the next save re-enqueues, idempotently". True only
        // IF THERE IS A NEXT SAVE: a recipe whose owner never edits again never re-derived its overflow,
        // so that version was never archived, with no alert and no DLQ. `archiveSweeper` selects FROM the
        // outbox, so it can only re-drive a row that already exists.
        //
        // ⛔ And the catch could not have survived anyway: Postgres aborts a transaction on any statement
        // error, so swallowing inside one would silently discard the whole save.
        const dal = fakeDal({
            createSnapshot: vi
                .fn()
                .mockResolvedValue(makeVersionRow({ id: 'v-new', recipeId: 'r-1', versionNumber: 12 })),
            findVersionsBeyondRetention: vi
                .fn()
                .mockResolvedValue([makeVersionRow({ id: 'old-1', recipeId: 'r-1', versionNumber: 1 })]),
        });
        const failing: FakePendingArchives = { enqueueMany: vi.fn().mockRejectedValue(new Error('db down')) };

        await expect(
            makeService(dal, failing).createSnapshot(
                { recipeId: 'r-1', versionNumber: 12, snapshot: SNAPSHOT, createdBy: 'owner-1' },
                FAKE_TX,
            ),
        ).rejects.toThrow('db down');
    });
});

describe('VersionsService.restore', () => {
    const OWNER = '01J000000000000000000FREE0';
    const PRINCIPAL: Principal = {
        userId: OWNER,
        sub: 'clerk_sub',
        scopes: [],
        permissions: [],
        roles: [],
        principalKind: 'real',
        containment: 'enforce',
    };
    const RECIPE_ID = 'r-1';
    /** The caller's opaque bearer. */
    const CALLER = { kind: 'caller-token' } as never;

    const TARGET_SNAPSHOT: RecipeSnapshot = {
        version: 3,
        title: 'Old Title',
        description: 'old',
        // A snapshot's steps are full `RecipeStep`s — `recipeSnapshotSchema` rejects a bare
        // `{ instruction }`, so the archived shape must carry the identity fields too.
        steps: [{ id: 'rs-1', recipeId: RECIPE_ID, stepNumber: 1, instruction: 'Old step' }],
        ingredients: [
            {
                id: 'ri-1',
                recipeId: RECIPE_ID,
                ingredientId: '00000000-0000-4000-8000-0000000000aa',
                quantity: { kind: 'exact', value: 2 },
                unit: 'cup',
                displayText: 'sifted',
                sortOrder: 0,
                ingredientName: 'Flour',
                isUserEntered: false,
            },
        ],
        servings: 4,
        prepTimeMinutes: 5,
        cookTimeMinutes: 10,
    };

    /** The restored recipe the fake `update` returns — stands in for the RecipeResponse in the envelope. */
    const RESTORED_RECIPE = { id: RECIPE_ID, ownerId: OWNER, title: 'Old Title', currentVersion: 6 };

    /**
     * ⛔ REWRITTEN: the restore's permission check is the row-only `findOwnedRecipe`, not the detail read
     * `getById` — which REJECTS here, so a restore that uses it as a permission check fails rather than passing.
     */
    function fakeRecipes(overrides: Record<string, unknown> = {}): RecipesService {
        return {
            findOwnedRecipe: vi.fn().mockResolvedValue({ ownerId: OWNER, currentVersion: 5 }),
            getById: vi.fn().mockRejectedValue(new Error('restore must not authorize through the detail read')),
            update: vi.fn().mockResolvedValue(RESTORED_RECIPE),
            ...overrides,
        } as unknown as RecipesService;
    }

    it('restores by versionNumber, applying the snapshot (incl. ingredients) and returning the envelope', async () => {
        const target = makeVersionRow({ id: 'v-3', recipeId: RECIPE_ID, versionNumber: 3, snapshot: TARGET_SNAPSHOT });
        const findByRecipeAndVersion = vi.fn().mockResolvedValue(target);
        const dal = fakeDal({
            findByRecipeAndVersion,
            createSnapshot: vi.fn().mockResolvedValue(makeVersionRow({ recipeId: RECIPE_ID, versionNumber: 6 })),
        });
        const recipes = fakeRecipes();
        const service = new VersionsService(
            dal,
            recipes,
            fakePendingArchives() as unknown as PendingArchivesDal,
            noArchive(),
            lineRestorer,
            fakeMediaKeys(),
        );

        const result = await service.restore(PRINCIPAL, RECIPE_ID, 3, CALLER);

        // The version is addressed by its integer number, scoped to the recipe (not a row UUID).
        expect(findByRecipeAndVersion).toHaveBeenCalledWith(RECIPE_ID, 3);
        // The restore reverts ingredients too — not just title/steps/times (the previously-dropped case).
        expect(recipes.update).toHaveBeenCalledWith(
            PRINCIPAL,
            RECIPE_ID,
            expect.objectContaining({
                // The optimistic-concurrency token comes from the ROW the permission check returned.
                expectedVersion: 5,
                title: 'Old Title',
                // The lines the restorer decided (plan 002 R52), never a name.
                ingredients: RESTORED_LINES,
            }),
            // ⛔ The caller's bearer is forwarded: `update`'s detail body IS the envelope's `recipe`, and without
            // it that body's nutrition comes from the in-process cache alone (REWRITTEN to require it).
            CALLER,
            // ⚠️ The restore now STATES what its version records instead of suppressing it. There is one
            // writer, so "two versions at the same number" is unreachable rather than avoided by a flag.
            { snapshot: { changeSummary: 'Restored from version 3', baseVersion: 3 } },
        );
        expect(lineRestorer.restoreLines).toHaveBeenCalledWith(CALLER, TARGET_SNAPSHOT.ingredients);
        // ⛔ ZERO, not one. The restore no longer writes its own version — `RecipesService.update` records
        // it inside the same transaction as the content write, from the directive above. Asserting the
        // absence is what stops the old second writer being reintroduced.
        expect(dal.createSnapshot).not.toHaveBeenCalled();
        // The response is the { recipe, restoredFromVersion, currentVersion } envelope, not the version row.
        expect(result).toEqual({ recipe: RESTORED_RECIPE, restoredFromVersion: 3, currentVersion: 6 });
    });

    it('restores a pruned version that the archive holds under the owner-id form only', async () => {
        const read = vi
            .fn()
            .mockResolvedValueOnce(undefined)
            .mockResolvedValueOnce({ versionNumber: 3, snapshot: TARGET_SNAPSHOT });
        const update = vi.fn().mockResolvedValue(RESTORED_RECIPE);
        const recipes = fakeRecipes({ update });
        const service = new VersionsService(
            fakeDal({ findByRecipeAndVersion: vi.fn().mockResolvedValue(undefined) }),
            recipes,
            fakePendingArchives() as unknown as PendingArchivesDal,
            noArchive(read),
            lineRestorer,
            fakeMediaKeys(),
        );

        await service.restore(PRINCIPAL, RECIPE_ID, 3, CALLER);

        expect(read.mock.calls).toEqual([
            [`recipes/${OWNER_KEY}/${RECIPE_KEY}/versions/3.json`],
            [`recipes/${OWNER}/${RECIPE_ID}/versions/3.json`],
        ]);
        expect(update).toHaveBeenCalledWith(
            PRINCIPAL,
            RECIPE_ID,
            expect.objectContaining({ title: 'Old Title' }),
            CALLER,
            expect.anything(),
        );
    });

    it('⛔ writes NOTHING when a line cannot be restored — the 409 comes before the recipe update', async () => {
        const target = makeVersionRow({ id: 'v-3', recipeId: RECIPE_ID, versionNumber: 3, snapshot: TARGET_SNAPSHOT });
        const recipes = fakeRecipes();
        const refusal = versionLineUnrestorable([0]);
        const service = new VersionsService(
            fakeDal({ findByRecipeAndVersion: vi.fn().mockResolvedValue(target) }),
            recipes,
            fakePendingArchives() as unknown as PendingArchivesDal,
            noArchive(),
            fakeLineRestorer(vi.fn().mockRejectedValue(refusal)),
            fakeMediaKeys(),
        );

        await expect(service.restore(PRINCIPAL, RECIPE_ID, 3, CALLER)).rejects.toBe(refusal);
        expect(recipes.update).not.toHaveBeenCalled();
    });

    it("records the restorer's editor handle (deriveDisplayName) on the restore snapshot (W6 attribution)", async () => {
        const target = makeVersionRow({ id: 'v-3', recipeId: RECIPE_ID, versionNumber: 3, snapshot: TARGET_SNAPSHOT });
        const dal = fakeDal({
            findByRecipeAndVersion: vi.fn().mockResolvedValue(target),
            createSnapshot: vi.fn().mockResolvedValue(makeVersionRow({ recipeId: RECIPE_ID, versionNumber: 6 })),
        });
        const recipes = fakeRecipes();
        const service = new VersionsService(
            dal,
            recipes,
            fakePendingArchives() as unknown as PendingArchivesDal,
            noArchive(),
            lineRestorer,
            fakeMediaKeys(),
        );

        // ⚠️ REWRITTEN. The restorer is still the editor of the new version, but the handle is derived by
        // `RecipesService.update` from the same principal — one rule for all four write paths — so this
        // asserts the principal is FORWARDED rather than that this class derived a handle itself.
        const restorer = { ...PRINCIPAL, firstName: 'Amy', lastName: 'Pond' };

        await service.restore(restorer, RECIPE_ID, 3, CALLER);

        expect(recipes.update).toHaveBeenCalledWith(restorer, RECIPE_ID, expect.anything(), CALLER, expect.anything());
        expect(dal.createSnapshot).not.toHaveBeenCalled();
    });

    // ⛔ REWRITTEN: the NOT_OWNER decision lives in `RecipesService.findOwnedRecipe` (one copy of the rule),
    // so a non-owner is that check REJECTING; what this pins is that the restore propagates it untouched.
    it('rejects a non-owner with NOT_OWNER and never mutates the recipe', async () => {
        const target = makeVersionRow({ id: 'v-3', recipeId: RECIPE_ID, versionNumber: 3, snapshot: TARGET_SNAPSHOT });
        const dal = fakeDal({ findByRecipeAndVersion: vi.fn().mockResolvedValue(target) });
        const recipes = fakeRecipes({
            findOwnedRecipe: vi.fn().mockRejectedValue(notOwner(RECIPE_ID)),
        });
        const service = new VersionsService(
            dal,
            recipes,
            fakePendingArchives() as unknown as PendingArchivesDal,
            noArchive(),
            lineRestorer,
            fakeMediaKeys(),
        );

        await expect(service.restore(PRINCIPAL, RECIPE_ID, 3, CALLER)).rejects.toMatchObject({
            code: RecipeErrorCode.NOT_OWNER,
        });
        expect(recipes.update).not.toHaveBeenCalled();
    });

    it('throws RECIPE_NOT_FOUND (404) when the recipe has no version with that number', async () => {
        const dal = fakeDal({ findByRecipeAndVersion: vi.fn().mockResolvedValue(undefined) });
        const service = new VersionsService(
            dal,
            fakeRecipes(),
            fakePendingArchives() as unknown as PendingArchivesDal,
            noArchive(),
            lineRestorer,
            fakeMediaKeys(),
        );

        await expect(service.restore(PRINCIPAL, RECIPE_ID, 99, CALLER)).rejects.toMatchObject({
            code: RecipeErrorCode.RECIPE_NOT_FOUND,
        });
        expect(dal.createSnapshot).not.toHaveBeenCalled();
    });

    it('records the restore snapshot with its provenance (baseVersion + changeSummary) on the happy path', async () => {
        const target = makeVersionRow({ id: 'v-3', recipeId: RECIPE_ID, versionNumber: 3, snapshot: TARGET_SNAPSHOT });
        const dal = fakeDal({
            findByRecipeAndVersion: vi.fn().mockResolvedValue(target),
            createSnapshot: vi.fn().mockResolvedValue(makeVersionRow({ recipeId: RECIPE_ID, versionNumber: 6 })),
        });
        const recipes = fakeRecipes();
        const service = new VersionsService(
            dal,
            recipes,
            fakePendingArchives() as unknown as PendingArchivesDal,
            noArchive(),
            lineRestorer,
            fakeMediaKeys(),
        );

        await service.restore(PRINCIPAL, RECIPE_ID, 3, CALLER);

        // ⚠️ REWRITTEN. The restore's provenance now travels as a DIRECTIVE into the update that records
        // it, rather than as a second snapshot write this class performs afterwards. The provenance
        // itself is unchanged and still asserted — it is where it is written that moved.
        expect(recipes.update).toHaveBeenCalledWith(PRINCIPAL, RECIPE_ID, expect.anything(), CALLER, {
            snapshot: { changeSummary: 'Restored from version 3', baseVersion: 3 },
        });
        expect(dal.createSnapshot).not.toHaveBeenCalled();
    });

    it('⛔ FAILS the restore when its version row cannot be written', async () => {
        // ⚠️ REWRITTEN (owner ruling 2026-09-06). This asserted that a restore returned 200 even when its
        // snapshot write threw, because `recipes.update` had already committed the content. That is
        // exactly the defect: a restore reported as done, with no record that it happened.
        //
        // The restore no longer writes its own version at all — it states a `SnapshotDirective` and
        // `RecipesService.update` records it inside the same transaction as the content write. So the
        // failure now propagates from `update`, and the content does not commit either.
        const recipes = fakeRecipes();

        recipes.update = vi.fn().mockRejectedValue(new Error('version row refused'));

        const dal = fakeDal({
            findByRecipeAndVersion: vi
                .fn()
                .mockResolvedValue(
                    makeVersionRow({ recipeId: RECIPE_ID, versionNumber: 3, snapshot: TARGET_SNAPSHOT }),
                ),
        });

        const service = new VersionsService(
            dal,
            recipes,
            fakePendingArchives() as unknown as PendingArchivesDal,
            noArchive(),
            lineRestorer,
            fakeMediaKeys(),
        );

        await expect(service.restore(PRINCIPAL, RECIPE_ID, 3, CALLER)).rejects.toThrow('version row refused');
    });
});

describe('VersionsService — an archived version is read under either key form', () => {
    const OWNER = '01J000000000000000000FREE0';
    const RECIPE_ID = 'r-1';
    const NEW_KEY = `recipes/${OWNER_KEY}/${RECIPE_KEY}/versions/2.json`;
    const OLD_KEY = `recipes/${OWNER}/${RECIPE_ID}/versions/2.json`;
    const archived = { versionNumber: 2, snapshot: SNAPSHOT };

    /** A service whose database has pruned the version, so only the archive can answer. */
    const archiveOnly = (read: ReturnType<typeof vi.fn>, mediaKeys = fakeMediaKeys()): VersionsService =>
        new VersionsService(
            fakeDal({ findByRecipeAndVersion: vi.fn().mockResolvedValue(undefined) }),
            {
                findReadableRecipe: vi.fn().mockResolvedValue({ ownerId: OWNER, currentVersion: 12 }),
            } as unknown as RecipesService,
            fakePendingArchives() as unknown as PendingArchivesDal,
            noArchive(read),
            lineRestorer,
            mediaKeys,
        );

    it('asks the media-key form first, and not the owner-id form when it answers', async () => {
        const read = vi.fn().mockResolvedValue(archived);

        await expect(archiveOnly(read).get(OWNER, RECIPE_ID, 2)).resolves.toBe(archived);

        expect(read.mock.calls).toEqual([[NEW_KEY]]);
    });

    it('asks the owner-id form only after the media-key form has no object', async () => {
        const read = vi.fn().mockResolvedValueOnce(undefined).mockResolvedValueOnce(archived);

        await expect(archiveOnly(read).get(OWNER, RECIPE_ID, 2)).resolves.toBe(archived);

        expect(read.mock.calls).toEqual([[NEW_KEY], [OLD_KEY]]);
    });

    it('throws a storage error of the first read, and does not fall through', async () => {
        const read = vi.fn().mockRejectedValue(new Error('AccessDenied'));

        await expect(archiveOnly(read).get(OWNER, RECIPE_ID, 2)).rejects.toThrow('AccessDenied');

        expect(read).toHaveBeenCalledTimes(1);
    });

    it('reads no media key when the database holds the version', async () => {
        const findByRecipe = vi.fn();
        const service = new VersionsService(
            fakeDal({ findByRecipeAndVersion: vi.fn().mockResolvedValue(makeVersionRow()) }),
            {
                findReadableRecipe: vi.fn().mockResolvedValue({ ownerId: OWNER, currentVersion: 2 }),
            } as unknown as RecipesService,
            fakePendingArchives() as unknown as PendingArchivesDal,
            noArchive(),
            lineRestorer,
            fakeMediaKeys(findByRecipe),
        );

        await service.get(OWNER, RECIPE_ID, 2);

        expect(findByRecipe).not.toHaveBeenCalled();
    });
});

describe('VersionsService.list', () => {
    it('authorizes through the row-only findReadableRecipe — never the detail read — and lists newest-first rows', async () => {
        const OWNER = '01J000000000000000000FREE0';
        const findReadableRecipe = vi.fn().mockResolvedValue({ ownerId: OWNER, currentVersion: 1 });
        const getById = vi.fn();
        const rows = [makeVersionRow({ recipeId: 'r-1', versionNumber: 1 })];
        const service = new VersionsService(
            fakeDal({ listByRecipe: vi.fn().mockResolvedValue(rows) }),
            { findReadableRecipe, getById } as unknown as RecipesService,
            fakePendingArchives() as unknown as PendingArchivesDal,
            noArchive(),
            lineRestorer,
            fakeMediaKeys(),
        );

        await expect(service.list(OWNER, 'r-1')).resolves.toHaveLength(1);
        expect(findReadableRecipe).toHaveBeenCalledWith(OWNER, 'r-1');
        expect(getById).not.toHaveBeenCalled();
    });

    it('propagates the check’s RECIPE_NOT_FOUND without reading any version', async () => {
        const listByRecipe = vi.fn();
        const service = new VersionsService(
            fakeDal({ listByRecipe }),
            { findReadableRecipe: vi.fn().mockRejectedValue(recipeNotFound('r-1')) } as unknown as RecipesService,
            fakePendingArchives() as unknown as PendingArchivesDal,
            noArchive(),
            lineRestorer,
            fakeMediaKeys(),
        );

        await expect(service.list('01JSTRANGER0000000000000000', 'r-1')).rejects.toMatchObject({
            code: RecipeErrorCode.RECIPE_NOT_FOUND,
        });
        expect(listByRecipe).not.toHaveBeenCalled();
    });
});

describe('VersionsService.get', () => {
    const OWNER = '01J000000000000000000FREE0';
    const RECIPE_ID = 'r-1';

    it('fetches a version by its integer versionNumber, scoped to the recipe', async () => {
        const row = makeVersionRow({ id: 'v-2', recipeId: RECIPE_ID, versionNumber: 2 });
        const findByRecipeAndVersion = vi.fn().mockResolvedValue(row);
        const recipes = {
            findReadableRecipe: vi.fn().mockResolvedValue({ ownerId: OWNER, currentVersion: 2 }),
        } as unknown as RecipesService;
        const service = new VersionsService(
            fakeDal({ findByRecipeAndVersion }),
            recipes,
            fakePendingArchives() as unknown as PendingArchivesDal,
            noArchive(),
            lineRestorer,
            fakeMediaKeys(),
        );

        const result = await service.get(OWNER, RECIPE_ID, 2);

        expect(findByRecipeAndVersion).toHaveBeenCalledWith(RECIPE_ID, 2);
        expect(result).toMatchObject({ id: 'v-2', versionNumber: 2 });
    });

    it('throws RECIPE_NOT_FOUND (404) when the recipe has no version with that number', async () => {
        const recipes = {
            findReadableRecipe: vi.fn().mockResolvedValue({ ownerId: OWNER, currentVersion: 2 }),
        } as unknown as RecipesService;
        const service = new VersionsService(
            fakeDal({ findByRecipeAndVersion: vi.fn().mockResolvedValue(undefined) }),
            recipes,
            fakePendingArchives() as unknown as PendingArchivesDal,
            noArchive(),
            lineRestorer,
            fakeMediaKeys(),
        );

        await expect(service.get(OWNER, RECIPE_ID, 99)).rejects.toMatchObject({
            code: RecipeErrorCode.RECIPE_NOT_FOUND,
        });
    });

    it('falls back to the S3 archive when the version is evicted past the DB window (W8-a.7)', async () => {
        // The DB has pruned v2, but the archive reader finds it — get returns it transparently (no 404).
        const archived = makeVersionRow({ id: 'v-arch', recipeId: RECIPE_ID, versionNumber: 2 });
        const archivedVersion = { ...archived, createdAt: archived.createdAt.toISOString() };
        const recipes = {
            findReadableRecipe: vi.fn().mockResolvedValue({ ownerId: OWNER, currentVersion: 12 }),
        } as unknown as RecipesService;
        const read = vi.fn().mockResolvedValueOnce(undefined).mockResolvedValueOnce(archivedVersion);
        const service = new VersionsService(
            fakeDal({ findByRecipeAndVersion: vi.fn().mockResolvedValue(undefined) }),
            recipes,
            fakePendingArchives() as unknown as PendingArchivesDal,
            noArchive(read),
            lineRestorer,
            fakeMediaKeys(),
        );

        const result = await service.get(OWNER, RECIPE_ID, 2);

        expect(result.versionNumber).toBe(2);
        // Keyed under the recipe OWNER's archive prefix (where the worker wrote it).
        expect(read).toHaveBeenCalledWith(expect.stringContaining(`${OWNER}/${RECIPE_ID}/versions/2.json`));
    });

    it('404s only when BOTH the DB and the S3 archive miss (W8-a.7)', async () => {
        const recipes = {
            findReadableRecipe: vi.fn().mockResolvedValue({ ownerId: OWNER, currentVersion: 12 }),
        } as unknown as RecipesService;
        const service = new VersionsService(
            fakeDal({ findByRecipeAndVersion: vi.fn().mockResolvedValue(undefined) }),
            recipes,
            fakePendingArchives() as unknown as PendingArchivesDal,
            noArchive(vi.fn().mockResolvedValue(undefined)),
            lineRestorer,
            fakeMediaKeys(),
        );

        await expect(service.get(OWNER, RECIPE_ID, 99)).rejects.toMatchObject({
            code: RecipeErrorCode.RECIPE_NOT_FOUND,
        });
    });
});

/*
 * The U26/U27 cases — a restored line carries its preparation and section, and omits both rather than restoring
 * `""` — MOVED to `versionLine.restorer.test.ts`, because the restorer now builds the restored lines (plan 002 R52).
 */
