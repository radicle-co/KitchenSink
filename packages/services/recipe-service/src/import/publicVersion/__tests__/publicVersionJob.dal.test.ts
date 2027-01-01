import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { makeFakeDrizzle } from '../../../__testing__/makeFakeDrizzle.js';
import { statements } from '../../../__testing__/statements.js';
import type { RecipeDrizzle } from '../../../database/client.js';
import type { RecipeTx } from '../../../database/unitOfWork.js';
import { publicVersionJobs } from '../../../database/schema/publicVersionJobs.js';
import { PublicVersionJobDal, type NewPublicVersionJob } from '../publicVersionJob.dal.js';
import { isUnknownJobStateError, UnknownJobStateError } from '../unknownJobState.error.js';

const JOB_ID = '00000000-0000-4000-8000-000000000002';
const OWNER = '01JPUBLICVERSIONOWNER00001';

function setup(...results: unknown[]) {
    const fake = makeFakeDrizzle<RecipeDrizzle>();

    fake.enqueue(...results);

    return { fake, dal: new PublicVersionJobDal(fake.db) };
}

describe('PublicVersionJobDal', () => {
    it('reads a job by its id AND its owner', async () => {
        const { fake, dal } = setup([{ id: JOB_ID, state: 'pending' }]);

        await expect(dal.findOwned(JOB_ID, OWNER)).resolves.toEqual({ id: JOB_ID, state: 'pending' });
        expect(statements(fake, 'where')).toEqual([
            {
                text: '("public_version_jobs"."id" = $1 and "public_version_jobs"."user_id" = $2)',
                params: [JOB_ID, OWNER],
            },
        ]);
    });

    it('answers nothing when no row matches', async () => {
        const { dal } = setup([]);

        await expect(dal.findOwned(JOB_ID, OWNER)).resolves.toBeUndefined();
    });

    it('throws a typed error for a state that it does not know', async () => {
        const { dal } = setup([{ id: JOB_ID, state: 'paused' }]);

        await expect(dal.findOwned(JOB_ID, OWNER)).rejects.toSatisfy(isUnknownJobStateError);
    });

    it.each([
        { rows: [{ id: JOB_ID }], outcome: { kind: 'stored', id: JOB_ID } },
        { rows: [], outcome: { kind: 'pageTaken' } },
    ])('writes a job in the transaction given and answers $outcome.kind', async ({ rows, outcome }) => {
        const { fake, dal } = setup();
        const tx = makeFakeDrizzle<RecipeTx>();
        const job: NewPublicVersionJob = {
            sourceRecordId: JOB_ID,
            pageKey: 'https://example.org/soup',
            userId: OWNER,
            state: 'pending',
            path: 'public',
        };

        tx.enqueue(rows);

        await expect(dal.insert(tx.db, job)).resolves.toEqual(outcome);
        expect(fake.calls).toEqual([]);
        expect(tx.calls.find((call) => call.method === 'insert')?.args.at(0)).toBe(publicVersionJobs);
        expect(tx.calls.find((call) => call.method === 'values')?.args).toEqual([job]);
        const conflict = tx.calls.find((call) => call.method === 'onConflictDoNothing')?.args.at(0) as {
            target: unknown;
            where: SQL;
        };

        expect(conflict.target).toBe(publicVersionJobs.pageKey);
        // Literals and no parameter: PostgreSQL matches the partial index only by the text of its predicate.
        expect(new PgDialect().sqlToQuery(conflict.where)).toMatchObject({
            sql: `"public_version_jobs"."state" in ('pending', 'writing', 'ready')`,
            params: [],
        });
        expect(tx.calls.find((call) => call.method === 'returning')?.args).toEqual([{ id: publicVersionJobs.id }]);
    });

    it('names the job in the error for an unknown state', () => {
        expect(new UnknownJobStateError(JOB_ID)).toMatchObject({
            name: 'UnknownJobStateError',
            message: `Public version job ${JOB_ID} has a state that is not known.`,
        });
    });
});
