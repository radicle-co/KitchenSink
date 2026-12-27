/** Vitest global setup for the platform bootstrap's LOCAL e2e tier: each suite creates its own databases and roles. */
import { withRunDatabases } from '@kitchensink/service-test-harness';

export const setup = withRunDatabases();
