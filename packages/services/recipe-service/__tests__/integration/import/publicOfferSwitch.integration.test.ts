/**
 * The offer's switch as the import module makes it from the stage's markets: open when the stage names one. The closed
 * side is in `publicOffer.integration.test.ts`; the config of a started module is read once, so each side has a file.
 */
import 'reflect-metadata';

import { afterAll, describe, expect, it, vi } from 'vitest';

import type { BootedServiceApp } from '@kitchensink/service-test-harness';

import { PUBLIC_VERSIONS_OPEN } from '../../../src/import/import.tokens.js';
import { bootMockedRecipeApp } from '../../../tests/support/mockedRecipeApp.js';

let app: BootedServiceApp | undefined;

afterAll(async () => {
    await app?.close();
    vi.unstubAllEnvs();
});

describe('the public-version switch of the import module', () => {
    it('is open on a stage that names a market', async () => {
        vi.stubEnv('PUBLIC_VERSION_MARKETS', 'us');
        app = await bootMockedRecipeApp({ doubles: [] });

        expect(app.app.get(PUBLIC_VERSIONS_OPEN, { strict: false })).toBe(true);
    });
});
