import { defineConfig } from 'vitest/config';

/** Integration tier: the package through its `exports` map, with nothing mocked. No Docker, no network. */
export default defineConfig({
    test: {
        include: ['tests/**/*.integration.test.ts'],
        typecheck: { enabled: false },
    },
});
