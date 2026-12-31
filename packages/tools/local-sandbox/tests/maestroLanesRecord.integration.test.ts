/**
 * The door's record and admission wiring, through the real `bin/maestroLanes.ts`: it checks the tree against the head
 * the gate read, books room on the machine that runs the lanes, and says after every run whether the run is evidence.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { removeDoorRuns, runDoor } from './__fixtures__/doorHarness.js';

afterEach(removeDoorRuns);

describe('bin/maestroLanes.ts: admission and the evidence line', () => {
    it('refuses to start when HEAD moved since the gate read it', () => {
        // mutant: the door reads HEAD again for itself, so a commit made in between is run as the gated one
        const run = runDoor(['--platform', 'android'], { laterHead: 'd'.repeat(40) });

        expect(run.stdout).toMatch(/not started: HEAD moved while the run waited/u);
        expect(run.status).toBe(2);
    });

    it('refuses an iOS run when the Mac does not answer the room read', () => {
        // mutant: this machine's room read for lanes that start on the Mac
        const run = runDoor(['--platform', 'ios', '--no-wait', '--flows', 'recipes/accessibility']);

        expect(run.stdout).toMatch(/not started: the machine room could not be read/u);
        expect(run.status).toBe(2);
    });

    it('does not read the Mac for a platform with nothing to run', () => {
        // mutant: room booked for every platform the run names, so a Mac that is off refuses a run with no work
        // The iOS adapter reads the stack's ports even when it starts no lane.
        const run = runDoor(['--platform', 'ios', '--no-wait'], {
            env: {
                MAESTRO_LOCAL_RECIPE_HOST_PORT: '3110',
                MAESTRO_LOCAL_IDENTITY_HOST_PORT: '3111',
                MAESTRO_LOCAL_FOOD_HOST_PORT: '3112',
            },
        });

        expect(run.stdout).not.toMatch(/machine room could not be read/u);
        expect(run.status).toBe(0);
    });

    it('says a run that ran nothing is not evidence', () => {
        const run = runDoor(['--platform', 'android']);

        expect(run.stderr).toBe('');
        expect(run.status).toBe(0);
        expect(run.stdout).toMatch(/android: the run left no complete record/u);
        expect(run.stdout).toMatch(/android: evidence no$/mu);
    });
});

describe('bin/maestroLanes.ts: the two slots', () => {
    /** The stack's Mac-side ports, which the iOS adapter reads even when it starts no lane. */
    const PORTS = {
        MAESTRO_LOCAL_RECIPE_HOST_PORT: '3110',
        MAESTRO_LOCAL_IDENTITY_HOST_PORT: '3111',
        MAESTRO_LOCAL_FOOD_HOST_PORT: '3112',
    };

    it('keeps an android run state under the second slot, and still waits on the one shared lock', () => {
        // mutant: the lock path built from the slot state folder, which lets two runs go at once
        const run = runDoor(['--platform', 'android', '--no-wait'], { heldLock: true });

        expect(run.secondSlotFolderMade).toBe(true);
        expect(run.status).not.toBe(0);
        expect(run.stderr).toMatch(/maestroLanes\.lock/u);
    });

    it('makes no second slot folder for an iOS run', () => {
        const run = runDoor(['--platform', 'ios', '--no-wait'], { env: PORTS });

        expect(run.status).toBe(0);
        expect(run.secondSlotFolderMade).toBe(false);
    });

    it('gives each turn of a both run its own slot folder, and prints a line for each platform', () => {
        const run = runDoor(['--platform', 'both', '--no-wait'], {
            env: { ...PORTS, LOCAL_MAESTRO_ANDROID_ON: 'mac' },
        });

        expect(run.status).toBe(0);
        expect(run.secondSlotFolderMade).toBe(true);
        expect(run.stateFolderMade).toBe(true);
        expect(run.stdout).toMatch(/android: evidence no$/mu);
        expect(run.stdout).toMatch(/ios: evidence no$/mu);
    });
});
