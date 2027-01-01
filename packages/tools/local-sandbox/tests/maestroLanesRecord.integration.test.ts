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

    it('asks the selector to measure from the base commit of the pull request it gated', () => {
        // mutant: the base dropped, so a phone run with no pass record runs the whole tier
        const run = runDoor(['--platform', 'android']);

        expect(run.plannerCalls()).toEqual([expect.stringContaining(`--pr-base ${'b'.repeat(40)} --platform android`)]);
    });

    it('stops the selector on a signal, asks it for no further platform, and calls that no failure', () => {
        // mutants: the signal not passed to the selector; the platform loop not stopped
        const started = Date.now();
        const run = runDoor(['--platform', 'both'], { stoppedWhilePlanning: true });

        expect(Date.now() - started).toBeLessThan(15_000);
        expect(run.plannerCalls()).toHaveLength(1);
        // Killed, not waited for: this holds however slow the machine is.
        expect(run.plannerFinished()).toBe(false);
        // Signal 0 only asks whether the process exists.
        expect(() => process.kill(run.plannerPid(), 0)).toThrow(/ESRCH/u);
        expect(run.stderr + run.stdout).not.toMatch(/impact selector failed/u);
        // mutant: the door goes on to the lock and reports a run after the signal
        expect(run.stdout).toBe('');
        expect(run.status).toBe(143);
    });

    it('names each changed file the selector chose no flow for', () => {
        // mutant: the door drops the names, so a skipped file is never seen (R12.3)
        const run = runDoor(['--platform', 'android']);

        expect(run.stdout).toMatch(/android: no flow selected for notes\/a\.md$/mu);
    });

    // `laterHead` refuses the run once its flows are chosen, so these rows reach no device.
    const movedHead = 'd'.repeat(40);

    it('takes a narrowed plan that skips nothing', () => {
        // mutant: the door reads the skipped names a plan does not carry, and runs every flow for the failure
        const run = runDoor(['--platform', 'android', '--no-wait'], {
            laterHead: movedHead,
            plan: { skipped: undefined },
        });

        expect(run.stdout).toMatch(/not started: HEAD moved/u);
        expect(run.stdout).not.toMatch(/impact selector failed|no flow selected/u);
    });

    it('runs every flow of a platform whose selector fails, and still asks for the next', () => {
        // mutant: any failure read as a stopped run, so nothing is said and the next platform is never asked
        const run = runDoor(['--platform', 'both', '--no-wait'], { laterHead: movedHead, plannerFails: true });

        expect(run.stdout).toMatch(/impact selector failed on android, so every flow runs/u);
        expect(run.stdout).toMatch(/impact selector failed on ios, so every flow runs/u);
        expect(run.plannerCalls()).toHaveLength(2);
    });

    const offered = {
        mobile: { kind: 'all', reasons: ['orphan'] },
        unbundled: { files: ['packages/apps/commise/mobile/src/orphan.ts'], ids: [] },
    };

    it('runs what the selector offered when the built bundle holds none of the unplaced files', () => {
        // mutant: the door never builds the bundle, or never takes the offer
        const run = runDoor(['--platform', 'android'], {
            plan: offered,
            bundled: ['/packages/apps/commise/mobile/App.tsx', '/packages/apps/commise/mobile/src/shipped.ts'],
        });

        expect(run.stdout).toMatch(/android: no flow selected for .*orphan\.ts$/mu);
        expect(run.status).toBe(0);
    });

    it('keeps every flow, and says why, when the bundle cannot be built', () => {
        // iOS, so the whole tier stops at the room read of a Mac that does not answer and starts no lane.
        const run = runDoor(['--platform', 'ios', '--no-wait'], {
            plan: offered,
            env: {
                MAESTRO_LOCAL_RECIPE_HOST_PORT: '3110',
                MAESTRO_LOCAL_IDENTITY_HOST_PORT: '3111',
                MAESTRO_LOCAL_FOOD_HOST_PORT: '3112',
            },
        });

        expect(run.stdout).toMatch(/the app bundle could not be built, so every flow runs/u);
    });

    it('says a run that ran nothing is not evidence', () => {
        const run = runDoor(['--platform', 'android']);

        expect(run.stderr).toBe('');
        expect(run.status).toBe(0);
        expect(run.stdout).toMatch(/android: the run left no complete record/u);
        expect(run.stdout).toMatch(/android: evidence no$/mu);
    });
});
