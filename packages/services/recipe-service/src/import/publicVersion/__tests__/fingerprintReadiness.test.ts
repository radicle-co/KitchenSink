import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FINGERPRINT_CHECK_FAILED_METRIC } from '@kitchensink/recipe-core/public-version/event-names';
import { goldenMismatches } from '@kitchensink/wording-fingerprint/golden-set';

import { FingerprintReadiness, type FingerprintProbe } from '../fingerprintReadiness.js';

const matching: FingerprintProbe = { mismatches: () => [], unicodeVersion: '17.0' };

function run(probe?: FingerprintProbe) {
    const emit = vi.fn<(line: string) => void>();
    const readiness = new FingerprintReadiness(probe, emit, 'test');

    readiness.check();

    return { state: readiness.state, lines: emit.mock.calls.map(([line]) => line) };
}

describe('FingerprintReadiness', () => {
    let errors: string[];

    beforeEach(() => {
        errors = [];
        vi.spyOn(Logger.prototype, 'error').mockImplementation((message: unknown) => {
            errors.push(String(message));
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('answers differs before the check ran', () => {
        expect(new FingerprintReadiness().state).toBe('differs');
    });

    it('is ready in this process, with nothing replaced, and says nothing', () => {
        expect(run()).toEqual({ state: 'ready', lines: [] });
        expect(errors).toEqual([]);
    });

    it('answers differs for a wrong expected word, with one metric line and no word of the set', () => {
        const { state, lines } = run({
            ...matching,
            mismatches: () => goldenMismatches([['pepper', ['salt']]], [], []),
        });

        expect(state).toBe('differs');
        expect(lines).toHaveLength(1);
        expect(lines.at(0)).toContain(`"${FINGERPRINT_CHECK_FAILED_METRIC}":1`);
        expect(errors).toHaveLength(1);
        expect(`${lines.join()}${errors.join()}`).not.toMatch(/pepper|salt/u);
    });

    it('answers differs when the check itself fails, and does not repeat its message', () => {
        const { state, lines } = run({
            ...matching,
            mismatches: () => {
                throw new Error('pepper');
            },
        });

        expect(state).toBe('differs');
        expect(lines).toHaveLength(1);
        expect(`${lines.join()}${errors.join()}`).not.toContain('pepper');
    });

    it.each(['16.0', '17.1', undefined])('answers unicodeDiffers for the Unicode version %s', (unicodeVersion) => {
        const { state, lines } = run({ ...matching, unicodeVersion });

        expect(state).toBe('unicodeDiffers');
        expect(lines).toHaveLength(1);
        expect(errors).toEqual([expect.stringContaining('unicodeDiffers')]);
    });

    it('prefers differs when both differ', () => {
        expect(run({ mismatches: () => ['x'], unicodeVersion: '16.0' }).state).toBe('differs');
    });
});
