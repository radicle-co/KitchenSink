/**
 * The door's gate wiring, through the real `bin/maestroLanes.ts` with `gh` and `git` replaced by scripts on `PATH`. The
 * gate runs first and fails closed: a refusal exits 2 before the state folder exists, and the `ready-gate` subcommand
 * carries the draft waiver for one named flow whose own file the branch changed. A run whose selection is empty goes on
 * to the end of the door, so the pass record it writes (or, for a diagnosis run, does not write) is observed there.
 *
 * Nothing here touches a device, a network or AWS: stubs answer the `gh`, `git`, `npx` and environment calls, and no
 * lane starts.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { removeDoorRuns, runDoor, type DoorOptions } from './__fixtures__/doorHarness.js';

afterEach(removeDoorRuns);

const door = (argv: readonly string[], pr: DoorOptions['pr'], env: Readonly<Record<string, string>> = {}) =>
    runDoor(argv, { ...(pr === undefined ? {} : { pr }), env });

describe('bin/maestroLanes.ts: the ready gate comes first and fails closed', () => {
    it('refuses a branch with no pull request: exit 2, the named cause on stderr, and no state folder made', () => {
        const run = door(['--platform', 'android'], 'none');

        expect(run.status).toBe(2);
        expect(run.stderr).toMatch(/refused \(noPullRequest\)/u);
        expect(run.stateFolderMade).toBe(false);
    });

    it('prints each refusal of a draft whose CI has not passed, with its next step', () => {
        const run = door(['--platform', 'android'], { isDraft: true });

        expect(run.status).toBe(2);
        expect(run.stderr).toMatch(/refused \(draftPullRequest\).*Next: /u);
    });

    it('lets the ready-gate subcommand pass one named flow whose own file the draft changed, with CI failing', () => {
        const failing = {
            isDraft: true,
            statusCheckRollup: [
                {
                    name: 'ci / CI verdict',
                    status: 'COMPLETED',
                    conclusion: 'FAILURE',
                    startedAt: '2026-12-14T10:00:00Z',
                },
            ],
        };
        const run = door(['ready-gate', '--flows', 'recipes/a'], failing);

        expect(run.status).toBe(0);
        expect(run.stderr).not.toMatch(/refused/u);
    });

    it('refuses the same draft when the flow it names was not changed', () => {
        const run = door(['ready-gate', '--flows', 'recipes/other'], { isDraft: true });

        expect(run.status).toBe(2);
        expect(run.stderr).toMatch(/refused \(draftPullRequest\)/u);
    });
});

/**
 * S18. A diagnosis run is for finding a cause, so it writes no pass record whatever it earned. The ready run is the
 * control: the same door, the same empty selection, and it does write one, so a diagnosis run that stopped early could
 * not pass for a diagnosis run that was refused its record.
 */
describe('bin/maestroLanes.ts: only a ready run writes a pass record', () => {
    const throughTheDoor = (env: Readonly<Record<string, string>>) => door(['--platform', 'android'], {}, env);

    it('writes the pass record for a ready run', () => {
        const run = throughTheDoor({});

        expect(run.stderr).toBe('');
        expect(run.status).toBe(0);
        expect(run.stdout).toMatch(/android green stamp moved to this run/u);
        expect(run.passRecordFolderMade).toBe(true);
    });

    it('writes none for a diagnosis run that reaches the same end', () => {
        const run = throughTheDoor({ MAESTRO_DIAGNOSIS: 'finding a cause' });

        expect(run.status).toBe(0);
        expect(run.stdout).toMatch(/nothing to run on android/u);
        expect(run.stdout).not.toMatch(/green stamp moved/u);
        expect(run.passRecordFolderMade).toBe(false);
    });
});

describe('bin/maestroLanes.ts: a device class', () => {
    it('refuses a sized Android class on the WSL host: exit 2 and the reason on stderr', () => {
        const run = door(
            ['--platform', 'android', '--android-device', 'phone-320x568', '--flows', 'recipes/decimalInput'],
            {},
        );

        expect(run.stderr).toMatch(/phone-320x568 runs on the Mac/u);
        expect(run.status).toBe(2);
    });

    it('does not fail the ready-gate subcommand for a device class left in the environment', () => {
        const run = door(
            ['ready-gate', '--flows', 'recipes/a'],
            {},
            { E2E_IOS_DEVICE: 'iphone-se', E2E_ANDROID_DEVICE: 'phone-320x568' },
        );

        expect(run.stderr).not.toMatch(/maestro:lanes:/u);
        expect(run.status).toBe(0);
    });
});
