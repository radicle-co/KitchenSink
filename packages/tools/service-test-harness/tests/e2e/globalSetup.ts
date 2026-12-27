/** Vitest global setup for the harness's own LOCAL e2e tier: each suite creates what it needs itself. */
import { withRunDatabases } from '../../src/runDatabases.js';

export const setup = withRunDatabases(undefined, ['s3', 'sqs', 'dynamodb']);
