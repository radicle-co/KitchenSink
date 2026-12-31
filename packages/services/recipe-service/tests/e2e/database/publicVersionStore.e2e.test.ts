/**
 * The source records and the writing jobs through their repositories, against a real PostgreSQL: what is written comes
 * back equal, whole 64-bit hashes included, and another cook's job is not found.
 *
 * A source record cannot be deleted, so each row here makes its own page key and evidence id.
 */
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

import { createRecipeDrizzle, type RecipeDrizzle } from '../../../src/database/client.js';
import { withTransaction } from '../../../src/database/unitOfWork.js';
import { PublicVersionJobDal } from '../../../src/import/publicVersion/publicVersionJob.dal.js';
import { SourceRecordsDal, type NewSourceRecord } from '../../../src/import/publicVersion/sourceRecords.dal.js';
import { recipeDb } from '../../support/roleDb.js';

const OWNER = '01JPUBLICVERSIONSTORE00001';
const OTHER = '01JPUBLICVERSIONSTORE00002';

function makeRecord(evidenceId: string): NewSourceRecord {
    return {
        evidenceId,
        sourceKey: 'example.org',
        sourceClass: 'aggregator',
        classification: 'thirdParty',
        classificationInputs: { licence: 'absent' },
        fingerprintFormat: 1,
        fingerprintKeyVersion: 2,
        stepShingles: new Set([9223372036854775807n, -9223372036854775808n, 9007199254740993n, -1n]),
        titleShingles: new Set([5n, -5n]),
        titleHash: -9007199254740995n,
        pageKey: `https://example.org/${randomUUID()}`,
        publishedOn: '2026-01-31',
        language: 'en',
    };
}

describe('the repositories of source records and writing jobs', () => {
    let pool: pg.Pool;
    let db: RecipeDrizzle;
    let records: SourceRecordsDal;
    let jobs: PublicVersionJobDal;

    beforeAll(() => {
        pool = new pg.Pool({ connectionString: recipeDb().appUrl });
        db = createRecipeDrizzle(pool);
        records = new SourceRecordsDal(db, { state: 'ready' });
        jobs = new PublicVersionJobDal(db);
    });

    afterAll(async () => {
        await pool.query('DELETE FROM public_version_jobs WHERE user_id = $1', [OWNER]);
        await pool.end();
    });

    async function stored(record: NewSourceRecord): Promise<string> {
        const outcome = await records.insert(db, record);

        if (outcome.kind !== 'stored') {
            throw new Error('the record was refused');
        }

        return outcome.id;
    }

    it('gives a record back as it was written, with each set in ascending signed order', async () => {
        const record = makeRecord(randomUUID());
        const id = await stored(record);

        await expect(records.findById(id)).resolves.toEqual({
            ...record,
            id,
            stepShingles: [-9223372036854775808n, -1n, 9007199254740993n, 9223372036854775807n],
            titleShingles: [-5n, 5n],
            recordedAt: expect.any(Date) as Date,
        });
    });

    it('takes the highest id of the records of one evidence row with one time', async () => {
        const evidenceId = randomUUID();
        // Eight rows, so that a read without the tie break does not give the highest id by chance half the time.
        const ids = await withTransaction(db, async (tx) => {
            const inserted: string[] = [];

            for (let index = 0; index < 8; index += 1) {
                const outcome = await records.insert(tx, makeRecord(evidenceId));

                inserted.push(...(outcome.kind === 'stored' ? [outcome.id] : []));
            }

            return inserted;
        });
        const latest = await records.findLatestByEvidence(evidenceId);

        expect(ids).toHaveLength(8);
        expect(latest?.id).toBe(ids.sort((left, right) => left.localeCompare(right)).at(-1));
    });

    it('gives a job to the cook who owns it, and to no other cook', async () => {
        const record = makeRecord(randomUUID());
        const sourceRecordId = await stored(record);
        const jobId = await jobs.insert(db, {
            sourceRecordId,
            pageKey: record.pageKey,
            userId: OWNER,
            state: 'pending',
            path: 'public',
        });

        await expect(jobs.findOwned(jobId, OWNER)).resolves.toMatchObject({
            id: jobId,
            sourceRecordId,
            pageKey: record.pageKey,
            userId: OWNER,
            state: 'pending',
            path: 'public',
            publicWriterCalls: 0,
        });
        await expect(jobs.findOwned(jobId, OTHER)).resolves.toBeUndefined();
    });
});
