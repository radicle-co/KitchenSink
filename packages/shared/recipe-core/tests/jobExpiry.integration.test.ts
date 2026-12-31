/**
 * The job-expiry rule through the package's `exports` map.
 */
import { describe, expect, it } from 'vitest';

import { expiredJobState } from '@kitchensink/recipe-core/public-version/job-expiry';

describe('the expiry of a public-version job', () => {
    it('fails a job that waited more than ten minutes to be written', () => {
        expect(expiredJobState('pending', new Date(0), new Date(600_001))).toStrictEqual({
            state: 'failed',
            stateChangedAt: new Date(600_000),
        });
    });
});
