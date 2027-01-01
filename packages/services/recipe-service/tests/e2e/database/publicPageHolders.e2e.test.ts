/**
 * Which pages a public version holds, against a real PostgreSQL and as the service role: a readable version, a held or
 * private one, a live job of another cook, and this cook's own job.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';

import * as schema from '../../../src/database/schema/index.js';
import { firstRecordedOn, holdersOf } from '../../../src/import/publicVersion/pageHolders.dal.js';
import { insertRow } from '../../support/insertRow.js';
import { insertSourceRecord, type SourceRecordRow } from '../../support/insertSourceRecord.js';
import { recipeDb } from '../../support/roleDb.js';

const roleDb = recipeDb();
const COOK = '01JPAGEHOLDERS000000000001';
const OTHER = '01JPAGEHOLDERS000000000002';

describe('the holders of source pages', () => {
    let app: pg.Pool;

    interface Id {
        readonly id: string;
    }

    const record = (): Promise<SourceRecordRow> => insertSourceRecord(app);

    const version = async (of: SourceRecordRow, columns: Record<string, unknown> = {}): Promise<string> => {
        const row = await insertRow<Id>(app, 'recipes', {
            owner_id: OTHER,
            title: 'Soup',
            description: '',
            prep_time_minutes: 1,
            cook_time_minutes: 1,
            total_time_minutes: 2,
            servings: 4,
            visibility: 'public',
            status: 'published',
            origin: 'commiseWritten',
            source_record_id: of.id,
            source_page_key: of.page_key,
            public_credit: 'free',
            ...columns,
        });

        return row.id;
    };

    const job = (of: SourceRecordRow, columns: Record<string, unknown> = {}): Promise<Id> =>
        insertRow<Id>(app, 'public_version_jobs', {
            source_record_id: of.id,
            page_key: of.page_key,
            user_id: OTHER,
            state: 'pending',
            path: 'public',
            ...columns,
        });

    const ownImport = async (): Promise<string> => {
        const { id } = await insertRow<Id>(app, 'recipe_imports', {
            user_id: COOK,
            match_mode: 'bindBest',
            visibility: 'private',
            expected_total: 2,
        });

        for (const ordinal of [0, 1]) {
            await insertRow(app, 'recipe_import_items', {
                import_id: id,
                ordinal,
                title: 'x',
                payload: '{}',
                stage: 'received',
            });
        }

        return id;
    };

    const holders = (pages: readonly SourceRecordRow[], ownItems: { importId: string; ordinal: number }[] = []) =>
        holdersOf(
            drizzle(app, { schema }),
            pages.map((page) => page.page_key),
            { userId: COOK, ownItems },
        );

    beforeAll(() => {
        app = new pg.Pool({ connectionString: roleDb.appUrl, max: 2 });
    });

    afterAll(async () => {
        await app.end();
    });

    it('answers published only for a version every reader can open', async () => {
        const [readable, private_, held, draft, deleted, free] = await Promise.all([
            record(),
            record(),
            record(),
            record(),
            record(),
            record(),
        ]);
        const readableId = await version(readable);
        await version(private_, { visibility: 'private' });
        await version(held, { wording_hold: true });
        await version(draft, { status: 'draft' });
        await version(deleted, { deleted_at: new Date() });

        expect(await holders([readable, private_, held, draft, deleted, free])).toStrictEqual(
            new Map([
                [readable.page_key, { status: 'published', recipeId: readableId }],
                [private_.page_key, { status: 'inReview', recipeId: null }],
                [held.page_key, { status: 'inReview', recipeId: null }],
                [draft.page_key, { status: 'inReview', recipeId: null }],
            ]),
        );
    });

    it('counts every live job but this cook’s own for an item that is shown', async () => {
        const importId = await ownImport();
        const [shown, otherItem, noItem, someoneElse, ended] = await Promise.all([
            record(),
            record(),
            record(),
            record(),
            record(),
        ]);
        const item = (ordinal: number) => ({ import_item_import_id: importId, import_item_ordinal: ordinal });
        await job(shown, { user_id: COOK, ...item(0) });
        await job(otherItem, { user_id: COOK, ...item(1) });
        await job(noItem, { user_id: COOK });
        await job(someoneElse);
        await job(ended, { state: 'cancelled', finished_at: new Date() });

        const found = await holders([shown, otherItem, noItem, someoneElse, ended], [{ importId, ordinal: 0 }]);

        expect([...found.keys()].sort()).toStrictEqual(
            [otherItem, noItem, someoneElse].map((page) => page.page_key).sort(),
        );
        expect(found.get(someoneElse.page_key)).toStrictEqual({ status: 'writing', recipeId: null });
    });

    it('takes the older of two records as the first import, as a UTC day', async () => {
        const first = await insertSourceRecord(app, { recorded_at: '2026-01-31T23:30:00-05:00' });
        await insertSourceRecord(app, { page_key: first.page_key, recorded_at: '2026-06-01T00:00:00Z' });
        const without = `${first.page_key}/other`;

        expect(await firstRecordedOn(drizzle(app, { schema }), [first.page_key, without])).toStrictEqual(
            new Map([[first.page_key, '2026-02-01']]),
        );
    });
});
