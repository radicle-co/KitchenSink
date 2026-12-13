/**
 * The runner's ALARM STREAM CHECK (Android AE8, S3a U5b): the `cooking/cookingAlarm` flow rings the alarm, and once the
 * flow has ended the runner reads the audio service's event history ONCE and `androidAlarmAudioCheck.sh` decides whether a
 * player of the app started on the media stream since the flow began. The helper rows source the runner and call the two
 * functions; the run-mode rows execute the runner on the flow, so deleting a call or the `|| flow_rc=1` there, or ordering
 * the screen record before the verdict, fails a row.
 *
 * Executed as real `bash` with `adb` and `maestro` replaced by stubs on `PATH`; the check script itself is the real one.
 * The history it reads in the parser rows is the REAL events section a lane captured on Android 16 (sdk 36), kept in
 * `fixtures/audioPlayerEventsSdk36.txt`: the alarm player started on USAGE_MEDIA and paused 1.7 s later. The rows that bend
 * that text (a deleted line, another uid, a usage change) say what they changed.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it } from 'vitest';

const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const SCRIPT = join(REPO_ROOT, 'packages/apps/commise/mobile/tests/e2e/runMaestroFlows.sh');
const CHECK = join(REPO_ROOT, 'packages/apps/commise/mobile/tests/e2e/androidAlarmAudioCheck.sh');
const APP_ID = 'io.commise.mobile';
/** The app's uid on the lane that made the capture. */
const APP_UID = '10192';

/** Variables a caller's shell may hold that would steer the runner. */
const LEAKING = new Set(['MAESTRO_SCREEN_RECORD', 'MAESTRO_PLATFORM', 'ANDROID_SERIAL', 'MAESTRO_LOCAL']);

/** The real capture: its player started at 09:59:17.509 and paused at 09:59:19.243. */
const REAL_HISTORY = readFileSync(new URL('./fixtures/audioPlayerEventsSdk36.txt', import.meta.url), 'utf8');
const BEFORE_THE_FLOW = '12-13 09:59:00';
const AFTER_THE_START = '12-13 09:59:18';

const scratch: string[] = [];

afterAll(() => {
    for (const dir of scratch) {
        rmSync(dir, { recursive: true, force: true });
    }
});

/** The real history with every line that matches `pattern` taken out. */
const without = (pattern: RegExp): string =>
    REAL_HISTORY.split('\n')
        .filter((line) => !pattern.test(line))
        .join('\n');

interface Fixture {
    readonly dir: string;
    readonly calls: string;
}

/**
 * An `adb` that answers like an emulator whose audio service holds `history`, whose clock reads `clock`, and on which the
 * app's uid is `uid`. `history` null answers nothing to `dumpsys audio`, and `clock` null makes `date` fail.
 */
function fixture(
    history: string | null,
    clock: string | null = BEFORE_THE_FLOW,
    uid = APP_UID,
    serial = 'emulator-5556',
): Fixture {
    const dir = mkdtempSync(join(tmpdir(), 'maestro-alarm-check-'));
    scratch.push(dir);
    const calls = join(dir, 'calls.log');
    const dump = join(dir, 'dumpsys.txt');
    writeFileSync(calls, '');
    writeFileSync(dump, history ?? '');

    const stub = (name: string, body: string): void => {
        writeFileSync(join(dir, name), `#!/usr/bin/env bash\n${body}\n`);
        chmodSync(join(dir, name), 0o755);
    };

    stub(
        'adb',
        `printf 'adb %s\\n' "$*" >> "${calls}"
case "$*" in
    *get-serialno*) echo "${serial}" ;;
    *get-state*) echo device ;;
    *"pm list packages"*) echo "package:${APP_ID} uid:${uid}" ;;
    *"getprop ro.build.version.sdk"*) echo 36 ;;
    *"shell date"*) ${clock === null ? 'exit 1' : `echo "${clock}"`} ;;
    *"dumpsys audio"*) cat "${dump}" ;;
esac
exit 0`,
    );
    stub('maestro', 'exit "${STUB_MAESTRO_EXIT:-0}"');

    for (const name of ['node', 'npx']) {
        stub(name, 'exit 0');
    }

    return { dir, calls };
}

/** Run the check script on its own against `f`, with the cutoff `since`. */
function runCheck(f: Fixture, since: string, dumpDestination?: string) {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- bash is found on PATH, and the stubs placed first on PATH are what the test drives
    const run = spawnSync(
        'bash',
        [CHECK, 'emulator-5556', APP_ID, since, ...(dumpDestination ? [dumpDestination] : [])],
        {
            encoding: 'utf8',
            timeout: 20_000,
            env: { ...process.env, PATH: `${f.dir}:${process.env['PATH'] ?? ''}` },
        },
    );

    return { output: `${run.stdout}${run.stderr}`, status: run.status ?? -1 };
}

/** Source the runner and run `body` in its shell. */
function inRunner(f: Fixture, body: string, env: Readonly<Record<string, string>> = {}) {
    const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => !LEAKING.has(name)));

    // eslint-disable-next-line sonarjs/no-os-command-from-path -- bash is found on PATH, and the stubs placed first on PATH are what the test drives
    const run = spawnSync('bash', ['-c', `source "${SCRIPT}"; ${body}`], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        timeout: 30_000,
        env: { ...inherited, PATH: `${f.dir}:${process.env['PATH'] ?? ''}`, ...env },
    });

    return { output: `${run.stdout}${run.stderr}`, status: run.status ?? -1 };
}

describe('androidAlarmAudioCheck.sh', () => {
    it('passes on the real history: a media player of the app started and then paused', () => {
        const run = runCheck(fixture(REAL_HISTORY), BEFORE_THE_FLOW);

        expect(run.status, run.output).toBe(0);
        expect(run.output).toContain('PASS: the alarm player started on USAGE_MEDIA');
    });

    it('fails when the only start is older than the flow, so an earlier run on the emulator cannot pass this one', () => {
        // After 09:59:17.509 the started player is out of range; the later piid:95 is in range and never started.
        const run = runCheck(fixture(REAL_HISTORY), AFTER_THE_START);

        expect(run.status, run.output).toBe(1);
        expect(run.output).toContain('FAIL: a media player of io.commise.mobile was created but never started');
    });

    it('fails when no player of the app was made at or after the cutoff', () => {
        const run = runCheck(fixture(REAL_HISTORY), '12-13 09:59:20');

        expect(run.status, run.output).toBe(1);
        expect(run.output).toContain('FAIL: no player of io.commise.mobile was created since 12-13 09:59:20');
    });

    it('fails when the player was created but never started (the real text without its started line)', () => {
        const run = runCheck(fixture(without(/piid:87 event:started/)), BEFORE_THE_FLOW);

        expect(run.status, run.output).toBe(1);
        expect(run.output).toContain('FAIL: a media player of io.commise.mobile was created but never started');
    });

    it("fails when another app's player is the one that started (the real text with the uid changed)", () => {
        const run = runCheck(
            fixture(REAL_HISTORY.replaceAll(`uid/pid:${APP_UID}/`, 'uid/pid:10222/')),
            BEFORE_THE_FLOW,
        );

        expect(run.status, run.output).toBe(1);
        expect(run.output).toContain('FAIL: no player of io.commise.mobile was created since');
    });

    it('fails when the player moved off the media stream after it was created (a usage change line, as sdk 36 writes them)', () => {
        const moved = without(/piid:95/).replace(
            '12-13 09:59:17:509 player piid:87 event:started',
            [
                '12-13 09:59:17:509 player piid:87 new AudioAttributes:AudioAttributes: usage=USAGE_NOTIFICATION content=CONTENT_TYPE_SONIFICATION flags=0x800 tags= bundle=null',
                '12-13 09:59:17:509 player piid:87 event:started',
            ].join('\n'),
        );
        const run = runCheck(fixture(moved), BEFORE_THE_FLOW);

        expect(run.status, run.output).toBe(1);
        expect(run.output).toContain('not on the media stream');
    });

    it('passes when the started line belongs to the later player piid:95: any media player of the app that started counts', () => {
        const later = without(/piid:87 event:started/).replace(
            '12-13 09:59:19:265 player piid:87 event:stopped',
            '12-13 09:59:19:260 player piid:95 event:started\n12-13 09:59:19:265 player piid:87 event:stopped',
        );
        const run = runCheck(fixture(later), BEFORE_THE_FLOW);

        expect(run.status, run.output).toBe(0);
    });

    it('does not take piid:8 for piid:87', () => {
        const run = runCheck(
            fixture(REAL_HISTORY.replace('piid:87 event:started', 'piid:8 event:started')),
            BEFORE_THE_FLOW,
        );

        expect(run.status, run.output).toBe(1);
    });

    it('keeps the whole dump and prints where it is when it fails, and writes nothing when it passes', () => {
        const failing = fixture(REAL_HISTORY);
        const kept = join(failing.dir, 'evidence', 'audioDump.txt');
        const failed = runCheck(failing, AFTER_THE_START, kept);

        expect(failed.status, failed.output).toBe(1);
        expect(failed.output).toContain(`DIAG: the whole audio dump is in ${kept}`);
        expect(failed.output).toContain('DIAG: Android sdk 36');
        expect(readFileSync(kept, 'utf8')).toBe(REAL_HISTORY);

        const passing = fixture(REAL_HISTORY);
        const notKept = join(passing.dir, 'evidence', 'audioDump.txt');

        expect(runCheck(passing, BEFORE_THE_FLOW, notKept).status).toBe(0);
        expect(existsSync(notKept)).toBe(false);
    });

    it('answers an unreachable emulator with its own exit code 3 and a message, not the "wrong stream" code 1', () => {
        const f = fixture(REAL_HISTORY);

        writeFileSync(join(f.dir, 'adb'), '#!/usr/bin/env bash\necho "error: device offline" >&2\nexit 1\n');
        chmodSync(join(f.dir, 'adb'), 0o755);

        const run = runCheck(f, BEFORE_THE_FLOW);

        expect(run.status, run.output).toBe(3);
        expect(run.output).toContain('FAIL: the emulator emulator-5556 is not reachable');
    });

    it('answers a failing audio dump with exit code 3 and a reason, not a silent exit', () => {
        const f = fixture(REAL_HISTORY);

        writeFileSync(
            join(f.dir, 'adb'),
            `#!/usr/bin/env bash
case "$*" in
    *get-state*) echo device ;;
    *"pm list packages"*) echo "package:${APP_ID} uid:${APP_UID}" ;;
    *"dumpsys audio"*) echo "error: closed" >&2; exit 1 ;;
esac
exit 0
`,
        );
        chmodSync(join(f.dir, 'adb'), 0o755);

        const run = runCheck(f, BEFORE_THE_FLOW);

        expect(run.status, run.output).toBe(3);
        expect(run.output).toContain('FAIL: could not read the audio dump from emulator-5556');
    });

    it('refuses a missing cutoff with exit code 2', () => {
        const f = fixture(REAL_HISTORY);

        expect(runCheck(f, '').status).toBe(2);
    });
});

const START = 'maestro_alarm_stream_check_start cooking/cookingAlarm';

describe('maestro_alarm_stream_check_* on Android', () => {
    it('reads the device clock once at the start and judges the history against it', () => {
        const early = fixture(REAL_HISTORY, BEFORE_THE_FLOW);
        const late = fixture(REAL_HISTORY, AFTER_THE_START);

        expect(
            inRunner(early, `${START}; maestro_alarm_stream_check_finish 0`, { MAESTRO_PLATFORM: 'android' }).status,
        ).toBe(0);

        const stale = inRunner(late, `${START}; maestro_alarm_stream_check_finish 0`, { MAESTRO_PLATFORM: 'android' });

        expect(stale.status, stale.output).not.toBe(0);
        expect(readFileSync(early.calls, 'utf8').match(/shell date/g)).toHaveLength(1);
    });

    it('fails a passed flow when the emulator clock cannot be read, instead of skipping the check', () => {
        const f = fixture(REAL_HISTORY, null);
        const run = inRunner(f, `${START}; maestro_alarm_stream_check_finish 0`, { MAESTRO_PLATFORM: 'android' });

        expect(run.status, run.output).not.toBe(0);
        expect(run.output).toContain('FAIL: could not read the emulator clock');
    });

    it('fails a passed flow when no emulator serial is known', () => {
        const f = fixture(REAL_HISTORY, BEFORE_THE_FLOW, APP_UID, '');
        const run = inRunner(f, `${START}; maestro_alarm_stream_check_finish 0`, { MAESTRO_PLATFORM: 'android' });

        expect(run.status, run.output).not.toBe(0);
        expect(run.output).toContain('FAIL: could not read the emulator clock');
    });

    it("uses the lane's own emulator when ANDROID_SERIAL names one", () => {
        const f = fixture(REAL_HISTORY);

        inRunner(f, `${START}; maestro_alarm_stream_check_finish 0`, {
            MAESTRO_PLATFORM: 'android',
            ANDROID_SERIAL: 'emulator-5560',
        });

        const calls = readFileSync(f.calls, 'utf8');

        expect(calls).toContain('adb -s emulator-5560');
        expect(calls).not.toContain('emulator-5556');
    });

    it('keeps the whole dump in the failed flow evidence folder when the check fails, and no folder when it passes', () => {
        const stale = fixture(REAL_HISTORY, AFTER_THE_START);
        const evidence = join(stale.dir, 'evidence');
        const failed = inRunner(stale, `${START}; maestro_alarm_stream_check_finish 0`, {
            MAESTRO_PLATFORM: 'android',
            MAESTRO_EVIDENCE_DIR: evidence,
        });

        expect(failed.status, failed.output).not.toBe(0);
        expect(readFileSync(join(evidence, 'cooking__cookingAlarm', 'audioDump.txt'), 'utf8')).toBe(REAL_HISTORY);

        const good = fixture(REAL_HISTORY);
        const goodEvidence = join(good.dir, 'evidence');

        inRunner(good, `${START}; maestro_alarm_stream_check_finish 0`, {
            MAESTRO_PLATFORM: 'android',
            MAESTRO_EVIDENCE_DIR: goodEvidence,
        });

        expect(existsSync(goodEvidence)).toBe(false);
    });

    it('leaves a failed flow to its own result and does not read the audio history at all', () => {
        const f = fixture(null);
        const run = inRunner(f, `${START}; maestro_alarm_stream_check_finish 1`, { MAESTRO_PLATFORM: 'android' });

        expect(run.status, run.output).toBe(0);
        expect(readFileSync(f.calls, 'utf8')).not.toContain('dumpsys');
    });

    it('starts nothing for any other flow', () => {
        const f = fixture(REAL_HISTORY);
        const run = inRunner(
            f,
            'maestro_alarm_stream_check_start cooking/cookingModeFlow; maestro_alarm_stream_check_finish 0',
            { MAESTRO_PLATFORM: 'android' },
        );

        expect(run.status, run.output).toBe(0);
        expect(readFileSync(f.calls, 'utf8')).toBe('');
    });
});

describe('maestro_alarm_stream_check_* on iOS', () => {
    it('starts nothing, because the check reads Android audio records', () => {
        const f = fixture(REAL_HISTORY);
        const run = inRunner(f, `${START}; maestro_alarm_stream_check_finish 0`, { MAESTRO_PLATFORM: 'ios' });

        expect(run.status, run.output).toBe(0);
        expect(readFileSync(f.calls, 'utf8')).toBe('');
    });
});

describe('run mode: the alarm flow on Android', () => {
    const runMode = (history: string) => {
        const f = fixture(history);
        const record = join(f.dir, 'screenRecord.tsv');
        const manifest = join(f.dir, 'fixture.env');

        writeFileSync(manifest, 'E2E_SIGNIN_EMAIL=x@example.com\n');
        // eslint-disable-next-line sonarjs/no-os-command-from-path -- bash is found on PATH, and the stubs placed first on PATH are what the test drives
        const run = spawnSync('bash', [SCRIPT], {
            cwd: REPO_ROOT,
            encoding: 'utf8',
            timeout: 60_000,
            env: {
                ...process.env,
                PATH: `${f.dir}:${process.env['PATH'] ?? ''}`,
                E2E_SEED_CLI_DIR: '',
                MAESTRO_FIXTURE_ENV_FILE: manifest,
                MAESTRO_FLOW_SELECTOR: 'flow:cooking/cookingAlarm=true',
                MAESTRO_LOCAL: '1',
                MAESTRO_LOCAL_RECIPE_HOST_PORT: '3110',
                MAESTRO_LOCAL_IDENTITY_HOST_PORT: '3111',
                MAESTRO_LOCAL_FOOD_HOST_PORT: '3112',
                MAESTRO_SKIP_INSTALL: '1',
                ANDROID_SERIAL: 'emulator-5558',
                MAESTRO_SCREEN_RECORD: record,
                STUB_MAESTRO_EXIT: '0',
            },
        });

        return {
            status: run.status ?? -1,
            output: `${run.stdout}${run.stderr}`,
            record: existsSync(record) ? readFileSync(record, 'utf8').split('\n').filter(Boolean) : [],
        };
    };

    it('passes the flow, and records it passed, when a media player of the app started', () => {
        const run = runMode(REAL_HISTORY);

        expect(run.status, run.output).toBe(0);
        expect(run.record.at(-1)).toBe('result\tcooking/cookingAlarm\tpassed');
    });

    it('fails the flow, and records it failed, when no player of the app started', () => {
        const run = runMode(without(/piid:87 event:started/));

        expect(run.status, run.output).not.toBe(0);
        expect(run.output).toContain('ALARM STREAM CHECK FAILED');
        expect(run.record.at(-1)).toBe('result\tcooking/cookingAlarm\tfailed');
    });
});
