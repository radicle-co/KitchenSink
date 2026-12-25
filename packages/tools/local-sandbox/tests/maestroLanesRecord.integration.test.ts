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

    it('says a run that ran nothing is not evidence', () => {
        const run = runDoor(['--platform', 'android']);

        expect(run.stderr).toBe('');
        expect(run.status).toBe(0);
        expect(run.stdout).toMatch(/android: the run left no complete record/u);
        expect(run.stdout).toMatch(/android: evidence no$/mu);
    });
});
