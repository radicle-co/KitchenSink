import { defineConfig } from 'vitest/config';

/**
 * Integration tier for `@kitchensink/wording-fingerprint`. These specs import the package by its name, so they run
 * through the `exports` map and cross the generated tables, with nothing mocked. Kept OUT of the default `test` task
 * (whose glob is `**\/__tests__/**`); it runs via `npm run test:integration` and in CI. No Docker, no network.
 */
export default defineConfig({
    test: {
        include: ['tests/**/*.integration.test.ts'],
        typecheck: { enabled: false },
    },
});
