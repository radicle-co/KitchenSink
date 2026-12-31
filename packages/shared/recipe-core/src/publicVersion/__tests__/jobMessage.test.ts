/**
 * The message of the public-version queue: the job's id and nothing else.
 */
import { describe, expect, it } from 'vitest';

import { publicVersionJobMessageSchema } from '../jobMessage.js';

const jobId = '6f9f6a3e-2d1a-4b7e-9c55-3f0c1a2b4d5e';

describe('publicVersionJobMessageSchema', () => {
    it('takes a job id', () => {
        expect(publicVersionJobMessageSchema.parse({ jobId })).toStrictEqual({ jobId });
    });

    it.each([
        ['no id', {}],
        ['an id that is not a UUID', { jobId: 'job-1' }],
        ['one field more', { jobId, userId: 'user-1' }],
        ['a bare string', jobId],
    ])('refuses %s', (_name, message) => {
        expect(publicVersionJobMessageSchema.safeParse(message).success).toBe(false);
    });
});
