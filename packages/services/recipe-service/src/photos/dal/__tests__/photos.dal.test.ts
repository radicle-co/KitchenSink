/**
 * T034-test — unit tests for {@link PhotosDal}.
 *
 * The DAL is exercised over the same hand-rolled fake Drizzle client the recipe DAL suite uses: every
 * builder method is chainable and each `await`ed chain shifts one preconfigured result off a FIFO queue,
 * while `.values()` / `.set()` arguments are recorded for assertion. This pins the DAL's real logic —
 * the 10-photos-per-recipe cap (COUNT before INSERT → `MAX_PHOTOS_EXCEEDED`), append-to-end
 * `sortOrder` assignment, recipe-scoped reads/deletes, and the reorder sort_order rewrite — without a
 * database (that path is covered by the integration spec).
 */
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { RecipeErrorCode } from '@kitchensink/recipe-core';

import { MAX_PHOTOS_PER_RECIPE, PhotosDal, type CreatePhotoInput, type SaveGuard } from '../photos.dal.js';
import { isRecipeDomainError } from '../../photo.error.js';
import type { RecipeDrizzle } from '../../../database/client.js';
import type { RecipeTx } from '../../../database/unitOfWork.js';
import { makeFakeDrizzle, type FakeDrizzle } from '../../../__testing__/makeFakeDrizzle.js';
import { makeRecipePhotoRow } from '../../../__fixtures__/index.js';

/** A chainable, thenable query stub: builder methods return `this`; awaiting shifts one queued result. */
type FakeControl = FakeDrizzle<RecipeDrizzle>;

const createFakeDb = (): FakeControl => makeFakeDrizzle<RecipeDrizzle>();

/** All recorded `values(...)` argument payloads, in call order. */
function valuesPayloads(control: FakeControl): unknown[] {
    return control.calls.filter((call) => call.method === 'values').map((call) => call.args[0]);
}

/** All recorded `set(...)` argument payloads, in call order. */
function setPayloads(control: FakeControl): Record<string, unknown>[] {
    return control.calls.filter((call) => call.method === 'set').map((call) => call.args[0] as Record<string, unknown>);
}

const RECIPE_ID = '00000000-0000-4000-8000-00000000a001';

/** A row to save, with both copy names worked from the key. */
function input(s3Key: string, overrides: Partial<CreatePhotoInput> = {}): CreatePhotoInput {
    return {
        recipeId: RECIPE_ID,
        s3Key,
        thumbnailKey: `${s3Key}.thumb.jpg`,
        largeKey: `${s3Key}.large.jpg`,
        contentType: 'image/png',
        sizeBytes: 10,
        ...overrides,
    };
}

/** A save whose files are all there and whose time is not up. */
function guard(overrides: Partial<SaveGuard> = {}): SaveGuard {
    return {
        signal: new AbortController().signal,
        remainingMs: () => 4000,
        filesPresent: () => Promise.resolve(true),
        ...overrides,
    };
}

/** The statements given to `method` (`execute` unless said), as text and parameters, in order. */
function statements(control: FakeControl, method = 'execute'): { text: string; params: unknown[] }[] {
    const dialect = new PgDialect();

    return control.calls
        .filter((call) => call.method === method)
        .map((call) => {
            const { sql, params } = dialect.sqlToQuery(call.args[0] as SQL);

            return { text: sql, params };
        });
}

describe('PhotosDal.create', () => {
    let control: FakeControl;
    let dal: PhotosDal;

    beforeEach(() => {
        control = createFakeDb();
        dal = new PhotosDal(control.db);
    });

    it('appends the photo with sortOrder = current count, with both copy names', async () => {
        const inserted = makeRecipePhotoRow({ recipeId: RECIPE_ID, sortOrder: 3 });
        control.enqueue([], [{ count: 3 }], [inserted]);

        await expect(dal.create(input('k'), guard())).resolves.toEqual(inserted);

        expect(valuesPayloads(control)).toEqual([
            {
                recipeId: RECIPE_ID,
                s3Key: 'k',
                thumbnailKey: 'k.thumb.jpg',
                largeKey: 'k.large.jpg',
                contentType: 'image/png',
                sizeBytes: 10,
                sortOrder: 3,
            },
        ]);
    });

    it('bounds the wait for the lock by the time left, and every later statement by 1 second', async () => {
        control.enqueue([], [{ count: 0 }], [makeRecipePhotoRow()]);

        await dal.create(input('k'), guard({ remainingMs: () => 1234 }));

        const [lockWait, lock, statement] = statements(control);
        expect(lockWait).toEqual({ text: "select set_config('lock_timeout', $1, true)", params: ['1234ms'] });
        expect(lock.text).toContain('pg_advisory_xact_lock');
        expect(statement).toEqual({ text: "select set_config('statement_timeout', $1, true)", params: ['1000ms'] });
    });

    it('takes the time left when the transaction has its connection, not before', async () => {
        let left = 4000;
        const slowPool = {
            transaction: <T>(run: (tx: RecipeTx) => Promise<T>): Promise<T> => {
                left = 100;

                return control.db.transaction(run);
            },
        } as unknown as RecipeDrizzle;
        control.enqueue([], [{ count: 0 }], [makeRecipePhotoRow()]);

        await new PhotosDal(slowPool).create(input('k'), guard({ remainingMs: () => left }));

        expect(statements(control)[0]?.params).toEqual(['100ms']);
    });

    // `lock_timeout = 0` means no limit.
    it('never sets a lock wait of zero', async () => {
        control.enqueue([], [{ count: 0 }], [makeRecipePhotoRow()]);

        await dal.create(input('k'), guard({ remainingMs: () => -5 }));

        expect(statements(control)[0]?.params).toEqual(['1ms']);
    });

    it('throws MAX_PHOTOS_EXCEEDED (and does NOT insert) when the recipe already has 10 photos', async () => {
        control.enqueue([], [{ count: MAX_PHOTOS_PER_RECIPE }]);

        await expect(dal.create(input('k'), guard())).rejects.toSatisfy(
            (error) => isRecipeDomainError(error) && error.code === RecipeErrorCode.MAX_PHOTOS_EXCEEDED,
        );
        expect(valuesPayloads(control)).toEqual([]);
    });

    it('inserts nothing when a file of the photo is gone', async () => {
        control.enqueue([], [{ count: 0 }]);

        await expect(dal.create(input('k'), guard({ filesPresent: () => Promise.resolve(false) }))).rejects.toThrow(
            'A file of the photo is missing.',
        );
        expect(valuesPayloads(control)).toEqual([]);
    });

    it('inserts nothing when the time ran out while it waited and checked', async () => {
        const controller = new AbortController();
        control.enqueue([], [{ count: 0 }]);

        const filesPresent = (): Promise<boolean> => {
            controller.abort();

            return Promise.resolve(true);
        };

        await expect(dal.create(input('k'), guard({ signal: controller.signal, filesPresent }))).rejects.toThrow(
            'This operation was aborted',
        );
        expect(valuesPayloads(control)).toEqual([]);
    });

    it('answers a key it has stored with its row, without a file check or a write, even at the cap', async () => {
        const existing = makeRecipePhotoRow({ recipeId: RECIPE_ID, s3Key: 'k' });
        const filesPresent = vi.fn<SaveGuard['filesPresent']>();
        control.enqueue([existing]);

        await expect(dal.create(input('k'), guard({ filesPresent }))).resolves.toEqual(existing);
        expect(filesPresent).not.toHaveBeenCalled();
        expect(valuesPayloads(control)).toEqual([]);
        expect(setPayloads(control)).toEqual([]);
    });
});

describe('PhotosDal.removeUnlessSaved', () => {
    const NAMES = ['k', 'k.thumb.jpg', 'k.large.jpg'] as const;

    it('removes, under the lock, when no row holds any of the names', async () => {
        const control = createFakeDb();
        let ranBefore = 0;
        const remove = vi.fn<() => Promise<void>>(() => {
            ranBefore = statements(control).length;

            return Promise.resolve();
        });
        control.enqueue([]);

        await expect(new PhotosDal(control.db).removeUnlessSaved(RECIPE_ID, NAMES, remove)).resolves.toBeUndefined();

        expect(remove).toHaveBeenCalledOnce();
        // All three statements, the lock among them, ran before the removal.
        expect(ranBefore).toBe(3);
        const [lockWait, lock, statement] = statements(control);
        expect(lockWait.params).toEqual(['2000ms']);
        expect(lock.text).toContain('pg_advisory_xact_lock');
        expect(statement.params).toEqual(['1000ms']);
    });

    it('looks for each name in all three name columns of this recipe', async () => {
        const control = createFakeDb();
        control.enqueue([]);

        await new PhotosDal(control.db).removeUnlessSaved(RECIPE_ID, NAMES, () => Promise.resolve());

        const condition = control.calls.find((call) => call.method === 'where')?.args[0] as SQL;
        const { sql, params } = new PgDialect().sqlToQuery(condition);
        expect(sql).toMatch(/"recipe_id" = \$1 and .*"s3_key" in .* or .*"thumbnail_key" in .* or .*"large_key" in /u);
        expect(params).toEqual([RECIPE_ID, ...NAMES, ...NAMES, ...NAMES]);
    });

    it("removes nothing and answers this upload's row when it was saved", async () => {
        const control = createFakeDb();
        const remove = vi.fn<() => Promise<void>>();
        const saved = makeRecipePhotoRow({ s3Key: 'k' });
        control.enqueue([saved]);

        await expect(new PhotosDal(control.db).removeUnlessSaved(RECIPE_ID, NAMES, remove)).resolves.toEqual(saved);
        expect(remove).not.toHaveBeenCalled();
    });

    it('removes nothing and answers nothing when another row holds one of the names', async () => {
        const control = createFakeDb();
        const remove = vi.fn<() => Promise<void>>();
        control.enqueue([makeRecipePhotoRow({ s3Key: 'other', thumbnailKey: 'k' })]);

        await expect(new PhotosDal(control.db).removeUnlessSaved(RECIPE_ID, NAMES, remove)).resolves.toBeUndefined();
        expect(remove).not.toHaveBeenCalled();
    });
});

describe('PhotosDal.findByKey', () => {
    it('answers the row of the upload, or nothing', async () => {
        const control = createFakeDb();
        const dal = new PhotosDal(control.db);
        const row = makeRecipePhotoRow({ s3Key: 'k' });
        control.enqueue([row], []);

        await expect(dal.findByKey(RECIPE_ID, 'k')).resolves.toEqual(row);
        await expect(dal.findByKey(RECIPE_ID, 'other')).resolves.toBeUndefined();
    });
});

describe('PhotosDal.findByRecipe', () => {
    it('returns the recipe rows (ordered by sortOrder upstream)', async () => {
        const control = createFakeDb();
        const dal = new PhotosDal(control.db);
        const rows = [makeRecipePhotoRow({ id: 'p-1', sortOrder: 0 }), makeRecipePhotoRow({ id: 'p-2', sortOrder: 1 })];
        control.enqueue(rows);

        expect(await dal.findByRecipe(RECIPE_ID)).toEqual(rows);
        // The cover rule's order (`coverPhotoSql.ts`), so the gallery and the cover name the same first photo.
        const order = control.calls.find((call) => call.method === 'orderBy')?.args as SQL[];
        expect(order.map((term) => new PgDialect().sqlToQuery(term).sql)).toEqual([
            '"recipe_photos"."sort_order" asc',
            '"recipe_photos"."created_at" asc',
            '"recipe_photos"."id" asc',
        ]);
    });
});

describe('PhotosDal.findById', () => {
    it('returns the row when present', async () => {
        const control = createFakeDb();
        const dal = new PhotosDal(control.db);
        const row = makeRecipePhotoRow({ id: 'p-9' });
        control.enqueue([row]);

        expect(await dal.findById('p-9')).toEqual(row);
    });

    it('returns undefined when absent', async () => {
        const control = createFakeDb();
        const dal = new PhotosDal(control.db);
        control.enqueue([]);

        expect(await dal.findById('missing')).toBeUndefined();
    });
});

describe('PhotosDal.delete', () => {
    // Returns the FULL removed row (not a bare boolean): the caller needs `s3Key`/`thumbnailKey` to know
    // which CloudFront paths to invalidate (HAZ-051/067/039) — reading them back via a SEPARATE query after
    // the row is already gone would be a race (and a needless extra round trip) when `.returning()` already
    // hands back everything the DELETE just removed.
    it('returns the removed row when one was removed', async () => {
        const control = createFakeDb();
        const dal = new PhotosDal(control.db);
        const removed = makeRecipePhotoRow({ id: 'p-1', recipeId: RECIPE_ID });
        control.enqueue([removed]);

        expect(await dal.delete(RECIPE_ID, 'p-1')).toEqual(removed);
    });

    it('returns undefined when nothing matched', async () => {
        const control = createFakeDb();
        const dal = new PhotosDal(control.db);
        control.enqueue([]);

        expect(await dal.delete(RECIPE_ID, 'missing')).toBeUndefined();
    });
});

describe('PhotosDal.reorder', () => {
    it('rewrites sort_order to the given index order and returns the reordered rows', async () => {
        const control = createFakeDb();
        const dal = new PhotosDal(control.db);
        const reordered = [
            makeRecipePhotoRow({ id: 'p-2', sortOrder: 0 }),
            makeRecipePhotoRow({ id: 'p-1', sortOrder: 1 }),
        ];
        // FOR UPDATE current-ids SELECT (a permutation of the request) → two per-id UPDATEs (no result
        // read) → final ordered SELECT.
        control.enqueue([{ id: 'p-1' }, { id: 'p-2' }], undefined, undefined, reordered);

        const result = await dal.reorder(RECIPE_ID, ['p-2', 'p-1']);

        expect(result).toEqual(reordered);

        const sets = setPayloads(control);
        expect(sets[0]).toMatchObject({ sortOrder: 0 });
        expect(sets[1]).toMatchObject({ sortOrder: 1 });
    });

    it('returns null and writes NOTHING when the request is not an exact permutation', async () => {
        const control = createFakeDb();
        const dal = new PhotosDal(control.db);
        // Current photos are {p-1, p-2} but the request only lists p-1 (a partial reorder).
        control.enqueue([{ id: 'p-1' }, { id: 'p-2' }]);

        const result = await dal.reorder(RECIPE_ID, ['p-1']);

        expect(result).toBeNull();
        // No sort_order was rewritten — the corruption path is closed at the DAL.
        expect(setPayloads(control)).toHaveLength(0);
    });

    /** The recipe's rows as the lock read returns them: a shown photo has a small copy. */
    const current = [
        { id: 'p-1', thumbnailKey: 'p-1.thumb.jpg' },
        { id: 'p-hidden', thumbnailKey: null },
        { id: 'p-2', thumbnailKey: 'p-2.thumb.jpg' },
    ];

    /** The photo id and the place of each update, in order. */
    function placesWritten(control: FakeControl): unknown[][] {
        const ids = statements(control, 'where')
            .slice(1, -1)
            .map(({ params }) => params[0]);

        return setPayloads(control).map((set, index) => [ids[index], set['sortOrder']]);
    }

    it('locks the rows in one fixed order, so photos with no copy and one place keep theirs', async () => {
        const control = createFakeDb();
        control.enqueue(current, undefined, undefined, undefined, []);

        await new PhotosDal(control.db).reorder(RECIPE_ID, ['p-2', 'p-1']);

        // The first ordered read is the locking one. Photos with no copy are placed in the order that it gives.
        const order = control.calls.find((call) => call.method === 'orderBy')?.args as SQL[];
        expect(order.map((term) => new PgDialect().sqlToQuery(term).sql)).toEqual([
            '"recipe_photos"."sort_order" asc',
            '"recipe_photos"."created_at" asc',
            '"recipe_photos"."id" asc',
        ]);
    });

    it('orders the shown photos as asked, and puts a photo with no copy after them', async () => {
        const control = createFakeDb();
        control.enqueue(current, undefined, undefined, undefined, []);

        await expect(new PhotosDal(control.db).reorder(RECIPE_ID, ['p-2', 'p-1'])).resolves.toEqual([]);

        expect(placesWritten(control)).toEqual([
            ['p-2', 0],
            ['p-1', 1],
            ['p-hidden', 2],
        ]);
    });

    it('refuses a request that names a photo with no copy', async () => {
        const control = createFakeDb();
        control.enqueue(current);

        await expect(new PhotosDal(control.db).reorder(RECIPE_ID, ['p-2', 'p-1', 'p-hidden'])).resolves.toBeNull();
        expect(setPayloads(control)).toHaveLength(0);
    });
});
