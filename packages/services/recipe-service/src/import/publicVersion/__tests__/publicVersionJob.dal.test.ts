import { getTableColumns } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { publicVersionJobs } from '../../../database/schema/publicVersionJobs.js';
import { isUnknownJobStateError, PublicVersionJobDal } from '../publicVersionJob.dal.js';
import { capturingDb } from './capturingDb.js';

const JOB_ID = '00000000-0000-4000-8000-000000000002';
const OWNER = '01JPUBLICVERSIONOWNER00001';

/** A stored row in column order; a column that is not named is null. */
function storedRow(values: Record<string, unknown>): unknown[] {
    return Object.keys(getTableColumns(publicVersionJobs)).map((column) => values[column] ?? null);
}

const stored = {
    id: JOB_ID,
    userId: OWNER,
    state: 'pending',
    createdAt: '2026-01-01 00:00:00+00',
    stateChangedAt: '2026-01-01 00:00:00+00',
};

describe('PublicVersionJobDal', () => {
    it('reads a job by its id AND its owner', async () => {
        const { db, queries } = capturingDb([storedRow(stored)]);

        await expect(new PublicVersionJobDal(db).findOwned(JOB_ID, OWNER)).resolves.toMatchObject({
            id: JOB_ID,
            state: 'pending',
        });
        expect(queries.at(0)?.text).toMatch(/where \(.*"id" = \$1 and .*"user_id" = \$2\)/u);
        expect(queries.at(0)?.params).toEqual([JOB_ID, OWNER, 1]);
    });

    it('answers nothing when no row matches', async () => {
        const { db } = capturingDb([]);

        await expect(new PublicVersionJobDal(db).findOwned(JOB_ID, OWNER)).resolves.toBeUndefined();
    });

    it('throws a typed error for a state that it does not know', async () => {
        const { db } = capturingDb([storedRow({ ...stored, state: 'paused' })]);

        await expect(new PublicVersionJobDal(db).findOwned(JOB_ID, OWNER)).rejects.toSatisfy(isUnknownJobStateError);
    });

    it('writes a job and answers its id', async () => {
        const { db, queries } = capturingDb([[JOB_ID]]);

        await expect(
            new PublicVersionJobDal(db).insert(db, {
                sourceRecordId: JOB_ID,
                pageKey: 'https://example.org/soup',
                userId: OWNER,
                state: 'pending',
                path: 'public',
            }),
        ).resolves.toBe(JOB_ID);
        expect(queries.at(0)?.text).toContain('insert into "public_version_jobs"');
        expect(queries.at(0)?.params).toContain(OWNER);
    });
});
