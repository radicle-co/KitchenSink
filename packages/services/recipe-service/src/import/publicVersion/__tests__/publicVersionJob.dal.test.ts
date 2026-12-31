import { describe, expect, it } from 'vitest';

import { makeFakeDrizzle } from '../../../__testing__/makeFakeDrizzle.js';
import { statements } from '../../../__testing__/statements.js';
import type { RecipeDrizzle } from '../../../database/client.js';
import { publicVersionJobs } from '../../../database/schema/publicVersionJobs.js';
import { isUnknownJobStateError, PublicVersionJobDal, type NewPublicVersionJob } from '../publicVersionJob.dal.js';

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

    it('writes a job and answers its id', async () => {
        const { fake, dal } = setup([{ id: JOB_ID }]);
        const job: NewPublicVersionJob = {
            sourceRecordId: JOB_ID,
            pageKey: 'https://example.org/soup',
            userId: OWNER,
            state: 'pending',
            path: 'public',
        };

        await expect(dal.insert(fake.db, job)).resolves.toBe(JOB_ID);
        expect(fake.calls.find((call) => call.method === 'insert')?.args.at(0)).toBe(publicVersionJobs);
        expect(fake.calls.find((call) => call.method === 'values')?.args).toEqual([job]);
    });
});
