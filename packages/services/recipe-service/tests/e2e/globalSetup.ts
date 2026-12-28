/**
 * Vitest global setup for the recipe service's LOCAL e2e tier: the harness (`../support/localHarness.ts`) on the
 * tier's database, LocalStack buckets and queues, and the seeded world.
 *
 * @sideEffect Network + database I/O. The teardown deletes every database, bucket and queue of this run.
 */
import { withRunDatabases } from '@kitchensink/service-test-harness';

import { prepareHarness } from '../support/localHarness.js';
import { recipeDbSpec } from '../support/roleDb.js';

export const setup = withRunDatabases(async () => {
    await prepareHarness(recipeDbSpec());
}, ['s3', 'sqs']);
