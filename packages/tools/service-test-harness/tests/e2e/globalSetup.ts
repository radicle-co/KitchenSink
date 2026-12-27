/** Vitest global setup for the harness's own LOCAL e2e tier: each suite provisions its database itself. */
import { withRunDatabases } from '../../src/runDatabases.js';

export const setup = withRunDatabases();
