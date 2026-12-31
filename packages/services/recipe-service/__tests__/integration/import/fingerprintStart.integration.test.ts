/**
 * The fingerprint check inside the service as Nest wires it, with every store mocked (`docs/CODING_STANDARDS.md` §7.1a).
 *
 * One instance answers both the start and the writer of the source records: two instances would leave the writer's at
 * `differs` for ever. A process whose check fails still starts and serves, and writes no record.
 */
import 'reflect-metadata';

import type { BootedServiceApp } from '@kitchensink/service-test-harness';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeFakeDrizzle } from '../../../src/__testing__/makeFakeDrizzle.js';
import type { RecipeDrizzle } from '../../../src/database/client.js';
import { FINGERPRINT_CHECK_FAILED_METRIC } from '../../../src/import/publicVersion/fingerprintCheckMetric.js';
import { FingerprintReadiness } from '../../../src/import/publicVersion/fingerprintReadiness.js';
import { SourceRecordsDal, type NewSourceRecord } from '../../../src/import/publicVersion/sourceRecords.dal.js';
import { bootMockedRecipeApp } from '../../../tests/support/mockedRecipeApp.js';

const record: NewSourceRecord = {
    sourceKey: 'example.org',
    sourceClass: 'site',
    classification: 'open',
    classificationInputs: {},
    fingerprintFormat: 1,
    fingerprintKeyVersion: 1,
    stepShingles: new Set([1n]),
    titleShingles: new Set([2n]),
    titleHash: 3n,
    pageKey: 'https://example.org/soup',
};

describe('the fingerprint check in the running service', () => {
    let booted: BootedServiceApp | undefined;

    afterEach(async () => {
        await booted?.close();
        booted = undefined;
    });

    it('is one instance, ready after its check in this process', async () => {
        booted = await bootMockedRecipeApp({ doubles: [] });

        const readiness = booted.app.get(FingerprintReadiness);

        readiness.check();

        expect(booted.app.get(FingerprintReadiness).state).toBe('ready');
    });

    it('serves, writes no record and writes one metric line when the check throws', async () => {
        const emit = vi.fn<(line: string) => void>();
        const failing = new FingerprintReadiness(
            {
                mismatches: () => {
                    throw new Error('the check failed');
                },
                unicodeVersion: '17.0',
            },
            emit,
            'test',
        );

        booted = await bootMockedRecipeApp({ doubles: [{ provide: FingerprintReadiness, useValue: failing }] });

        const readiness = booted.app.get(FingerprintReadiness);
        const fake = makeFakeDrizzle<RecipeDrizzle>();

        readiness.check();

        await expect(new SourceRecordsDal(fake.db, readiness).insert(fake.db, record)).resolves.toEqual({
            kind: 'refused',
        });
        expect(fake.calls).toEqual([]);
        expect(emit.mock.calls).toEqual([[expect.stringContaining(FINGERPRINT_CHECK_FAILED_METRIC)]]);
        expect((await fetch(`${booted.baseUrl}/health`)).status).toBe(200);
    });
});
