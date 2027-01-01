/**
 * The fingerprint check is a provider of the running service, with every store mocked
 * (`docs/CODING_STANDARDS.md` §7.1a), and is ready in this process.
 */
import 'reflect-metadata';

import type { BootedServiceApp } from '@kitchensink/service-test-harness';
import { afterEach, describe, expect, it } from 'vitest';

import { FingerprintReadiness } from '../../../src/import/publicVersion/fingerprintReadiness.js';
import { bootMockedRecipeApp } from '../../../tests/support/mockedRecipeApp.js';

describe('the fingerprint check in the running service', () => {
    let booted: BootedServiceApp | undefined;

    afterEach(async () => {
        await booted?.close();
        booted = undefined;
    });

    it('is a provider of the running service, and ready after its check in this process', async () => {
        booted = await bootMockedRecipeApp({ doubles: [] });

        const readiness = booted.app.get(FingerprintReadiness);

        readiness.check();

        expect(readiness.state).toBe('ready');
    });
});
