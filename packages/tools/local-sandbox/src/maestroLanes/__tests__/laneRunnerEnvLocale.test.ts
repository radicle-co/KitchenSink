import { describe, expect, it } from 'vitest';

import { laneRunnerEnv } from '../laneProcess.js';
import type { LaneSpec } from '../laneTypes.js';

const lane = {
    platform: 'ios',
    index: 1,
    count: 1,
    device: 'sim',
    driverPort: 7001,
    stateDir: '/state/ios-1',
    fixtureEnvFile: '/state/ios-1/fixture.env',
} as unknown as LaneSpec;

const input = { base: {}, lane, selector: '', lockDir: '/locks', evidenceDir: '/ev', adapterEnv: {} };

describe('the runner env carries the run locale for the flows (R9a)', () => {
    it.each([
        ['default', 'en-US'],
        ['en-GB', 'en-GB'],
        ['en-DE', 'en-DE'],
    ] as const)('names %s as MAESTRO_DEVICE_LOCALE=%s, the one tag the table gives', (locale, tag) => {
        expect(laneRunnerEnv({ ...input, locale })['MAESTRO_DEVICE_LOCALE']).toBe(tag);
    });

    it('names nothing when the run names no locale, so the flow sees an unset DEVICE_LOCALE', () => {
        expect(laneRunnerEnv(input)).not.toHaveProperty('MAESTRO_DEVICE_LOCALE');
    });
});
