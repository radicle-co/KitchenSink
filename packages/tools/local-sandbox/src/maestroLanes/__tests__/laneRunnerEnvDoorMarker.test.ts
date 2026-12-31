/** The runner env carries the door marker, which the runner needs to start a device run (901-A1, staff ruling A1-2). */
import { describe, expect, it } from 'vitest';

import { laneRunnerEnv } from '../laneProcess.js';
import { makeLane } from '../__fixtures__/macAndroidHostRig.js';

const input = {
    base: {},
    lane: makeLane({ platform: 'ios', device: 'sim', stateDir: '/state/ios-1' }),
    selector: '',
    lockDir: '/locks',
    evidenceDir: '/ev',
    adapterEnv: {},
};

describe('the runner env carries the door marker', () => {
    it('sets MAESTRO_DOOR_RUN for a lane the door starts', () => {
        expect(laneRunnerEnv(input)['MAESTRO_DOOR_RUN']).toBe('1');
    });

    it('sets it even when the caller exported something else', () => {
        expect(laneRunnerEnv({ ...input, base: { MAESTRO_DOOR_RUN: '' } })['MAESTRO_DOOR_RUN']).toBe('1');
    });

    it('gives the runner a phase file in the lane state folder, beside the screen record', () => {
        const env = laneRunnerEnv(input);

        expect(env['MAESTRO_PHASE_RECORD']).toBe('/state/ios-1/phaseRecord.tsv');
        expect(env['MAESTRO_PHASE_RECORD']).not.toBe(env['MAESTRO_SCREEN_RECORD']);
    });
});
