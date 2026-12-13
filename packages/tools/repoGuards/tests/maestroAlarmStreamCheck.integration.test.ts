/**
 * The runner's ALARM STREAM CHECK (Android AE8, S3a U5b): while the `cooking/cookingAlarm` flow runs on Android, the
 * runner starts `androidAlarmAudioCheck.sh` on the lane's emulator, and a check that fails fails the flow. The helper
 * rows source the runner and call the two functions; the run-mode rows execute the runner on the flow, so deleting a call
 * or the `|| flow_rc=1` there, or ordering the screen record before the verdict, fails a row.
 *
 * Executed as real `bash` with `adb` and `maestro` replaced by stubs on `PATH`; the check script itself is the real one.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it } from 'vitest';

const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const SCRIPT = join(REPO_ROOT, 'packages/apps/commise/mobile/tests/e2e/runMaestroFlows.sh');
const APP_ID = 'io.commise.mobile';

/** Variables a caller's shell may hold that would steer the runner. */
const LEAKING = new Set(['MAESTRO_SCREEN_RECORD', 'MAESTRO_PLATFORM', 'ANDROID_SERIAL', 'MAESTRO_LOCAL']);

const scratch: string[] = [];

afterAll(() => {
    for (const dir of scratch) {
        rmSync(dir, { recursive: true, force: true });
    }
});

/** A started player of the app (uid 10169), with the usage the stub plays it on. */
const player = (usage: string): string =>
    `AudioPlaybackConfiguration piid:87 deviceId:2 type:android.media.AudioTrack u/pid:10169/4669 state:started attr:AudioAttributes: usage=${usage} content=CONTENT_TYPE_UNKNOWN`;

interface Fixture {
    readonly dir: string;
    readonly calls: string;
}

/** An `adb` that answers like an emulator whose alarm player runs on `usage` (or plays nothing when `usage` is null). */
function fixture(usage: string | null): Fixture {
    const dir = mkdtempSync(join(tmpdir(), 'maestro-alarm-check-'));
    scratch.push(dir);
    const calls = join(dir, 'calls.log');
    writeFileSync(calls, '');

    const stub = (name: string, body: string): void => {
        writeFileSync(join(dir, name), `#!/usr/bin/env bash\n${body}\n`);
        chmodSync(join(dir, name), 0o755);
    };

    const playing = usage === null ? '' : `echo "${player(usage)}"`;

    stub(
        'adb',
        `printf 'adb %s\\n' "$*" >> "${calls}"
case "$*" in
    *get-serialno*) echo emulator-5556 ;;
    *get-state*) echo device ;;
    *"pm list packages"*) echo "package:${APP_ID} uid:10169" ;;
    *"dumpsys audio"*) echo "  mode (internal) = NORMAL"; ${playing} ;;
esac
exit 0`,
    );
    stub('maestro', 'exit "${STUB_MAESTRO_EXIT:-0}"');

    for (const name of ['node', 'npx']) {
        stub(name, 'exit 0');
    }

    return { dir, calls };
}

/** Source the runner and run `body` in its shell. */
function inRunner(f: Fixture, body: string, env: Readonly<Record<string, string>> = {}) {
    const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => !LEAKING.has(name)));

    const started = Date.now();
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- bash is found on PATH, and the stubs placed first on PATH are what the test drives
    const run = spawnSync('bash', ['-c', `source "${SCRIPT}"; ${body}`], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        timeout: 30_000,
        env: { ...inherited, PATH: `${f.dir}:${process.env['PATH'] ?? ''}`, ...env },
    });

    return { output: `${run.stdout}${run.stderr}`, status: run.status ?? -1, seconds: (Date.now() - started) / 1000 };
}

const START = 'maestro_alarm_stream_check_start cooking/cookingAlarm';
const CHECK = join(REPO_ROOT, 'packages/apps/commise/mobile/tests/e2e/androidAlarmAudioCheck.sh');

describe('maestro_alarm_stream_check_* on Android', () => {
    it('passes the flow when the alarm plays on the media stream, and names the serial it checked', () => {
        const f = fixture('USAGE_MEDIA');
        const run = inRunner(f, `${START}; maestro_alarm_stream_check_finish 0`, { MAESTRO_PLATFORM: 'android' });

        expect(run.status, run.output).toBe(0);
        expect(run.output).toContain('PASS');
        expect(readFileSync(f.calls, 'utf8')).toContain('adb -s emulator-5556');
    });

    it("uses the lane's own emulator when ANDROID_SERIAL names one", () => {
        const f = fixture('USAGE_MEDIA');

        inRunner(f, `${START}; maestro_alarm_stream_check_finish 0`, {
            MAESTRO_PLATFORM: 'android',
            ANDROID_SERIAL: 'emulator-5560',
        });

        const calls = readFileSync(f.calls, 'utf8');

        expect(calls).toContain('adb -s emulator-5560');
        expect(calls).not.toContain('emulator-5556');
    });

    it('keeps the whole audio dump in the failed flow evidence folder when the check fails', () => {
        const f = fixture('USAGE_ALARM');
        const evidence = join(f.dir, 'evidence');
        const run = inRunner(f, `${START}; maestro_alarm_stream_check_finish 0`, {
            MAESTRO_PLATFORM: 'android',
            MAESTRO_EVIDENCE_DIR: evidence,
        });

        expect(run.status, run.output).toBe(1);
        expect(readFileSync(join(evidence, 'cooking__cookingAlarm', 'audioDump.txt'), 'utf8')).toContain(
            'AudioPlaybackConfiguration',
        );
    });

    it('fails the flow when the alarm plays on another stream', () => {
        const f = fixture('USAGE_NOTIFICATION_RINGTONE');
        const run = inRunner(f, `${START}; maestro_alarm_stream_check_finish 0`, { MAESTRO_PLATFORM: 'android' });

        expect(run.status, run.output).not.toBe(0);
        expect(run.output).toContain('not on the media stream');
    });

    it('leaves a failed flow to its own result and does not wait out the check', () => {
        const f = fixture(null);
        const run = inRunner(f, `${START}; maestro_alarm_stream_check_finish 1`, { MAESTRO_PLATFORM: 'android' });

        expect(run.status, run.output).toBe(0);
        expect(run.seconds).toBeLessThan(10);
    });

    it('starts nothing for any other flow', () => {
        const f = fixture('USAGE_MEDIA');
        const run = inRunner(
            f,
            'maestro_alarm_stream_check_start cooking/cookingModeFlow; maestro_alarm_stream_check_finish 0',
            {
                MAESTRO_PLATFORM: 'android',
            },
        );

        expect(run.status, run.output).toBe(0);
        expect(readFileSync(f.calls, 'utf8')).toBe('');
    });
});

describe('maestro_alarm_stream_check_* on iOS', () => {
    it('starts nothing, because the check reads Android audio records', () => {
        const f = fixture('USAGE_MEDIA');
        const run = inRunner(f, `${START}; maestro_alarm_stream_check_finish 0`, { MAESTRO_PLATFORM: 'ios' });

        expect(run.status, run.output).toBe(0);
        expect(readFileSync(f.calls, 'utf8')).toBe('');
    });
});

describe('androidAlarmAudioCheck.sh', () => {
    it('answers an unreachable emulator with its own exit code 3 and a message, not the "wrong stream" code 1', () => {
        const f = fixture('USAGE_MEDIA');

        writeFileSync(join(f.dir, 'adb'), '#!/usr/bin/env bash\necho "error: device offline" >&2\nexit 1\n');
        chmodSync(join(f.dir, 'adb'), 0o755);

        // eslint-disable-next-line sonarjs/no-os-command-from-path -- bash is found on PATH, and the stubs placed first on PATH are what the test drives
        const run = spawnSync('bash', [CHECK, 'emulator-5556', APP_ID, '5'], {
            encoding: 'utf8',
            timeout: 20_000,
            env: { ...process.env, PATH: `${f.dir}:${process.env['PATH'] ?? ''}` },
        });

        expect(run.status, `${run.stdout}${run.stderr}`).toBe(3);
        expect(run.stderr).toContain('FAIL: the emulator emulator-5556 is not reachable');
    });

    it("on a failure prints the Android version and every playback line of the app's uid, in any state, and no other uid's", () => {
        const f = fixture(null);
        const mine = 'AudioPlaybackConfiguration piid:87 u/pid:10169/4669 state:paused attr:USAGE_MEDIA';
        const other = 'AudioPlaybackConfiguration piid:88 u/pid:10222/5000 state:started attr:USAGE_MEDIA';

        writeFileSync(
            join(f.dir, 'adb'),
            `#!/usr/bin/env bash
case "$*" in
    *get-state*) echo device ;;
    *"pm list packages"*) echo "package:${APP_ID} uid:10169" ;;
    *"getprop ro.build.version.sdk"*) echo 36 ;;
    *"dumpsys audio"*) echo "  mode (internal) = NORMAL"; echo "${mine}"; echo "${other}" ;;
esac
exit 0
`,
        );
        chmodSync(join(f.dir, 'adb'), 0o755);

        // eslint-disable-next-line sonarjs/no-os-command-from-path -- bash is found on PATH, and the stubs placed first on PATH are what the test drives
        const run = spawnSync('bash', [CHECK, 'emulator-5556', APP_ID, '1'], {
            encoding: 'utf8',
            timeout: 20_000,
            env: { ...process.env, PATH: `${f.dir}:${process.env['PATH'] ?? ''}` },
        });
        const output = `${run.stdout}${run.stderr}`;

        expect(run.status, output).toBe(1);
        expect(output).toContain('sdk 36');
        expect(output).toContain(mine);
        expect(output).not.toContain(other);
    });

    it("also prints the lines that name the app's player ids without its uid, and saves the whole dump to a file", () => {
        const f = fixture(null);
        const dump = join(f.dir, 'audioDump.txt');
        const created = 'new player piid:87 u/pid:10169/4669 type:android.media.AudioTrack';
        const started = 'piid:87 event:started';
        const unrelated = 'piid:90 event:started';
        const otherApp = 'new player piid:90 u/pid:10222/5000 type:android.media.AudioTrack';

        writeFileSync(
            join(f.dir, 'adb'),
            `#!/usr/bin/env bash
case "$*" in
    *get-state*) echo device ;;
    *"pm list packages"*) echo "package:${APP_ID} uid:10169" ;;
    *"getprop ro.build.version.sdk"*) echo 36 ;;
    *"dumpsys audio"*) printf '%s\\n' "  mode (internal) = NORMAL" "${created}" "${otherApp}" "${started}" "${unrelated}" ;;
esac
exit 0
`,
        );
        chmodSync(join(f.dir, 'adb'), 0o755);

        // eslint-disable-next-line sonarjs/no-os-command-from-path -- bash is found on PATH, and the stubs placed first on PATH are what the test drives
        const run = spawnSync('bash', [CHECK, 'emulator-5556', APP_ID, '1', dump], {
            encoding: 'utf8',
            timeout: 20_000,
            env: { ...process.env, PATH: `${f.dir}:${process.env['PATH'] ?? ''}` },
        });
        const output = `${run.stdout}${run.stderr}`;

        expect(run.status, output).toBe(1);
        expect(output).toContain(created);
        expect(output).toContain(started);
        expect(output).not.toContain(unrelated);
        expect(output).not.toContain(otherApp);
        expect(output).toContain(`DIAG: the whole audio dump is in ${dump}`);

        const saved = readFileSync(dump, 'utf8');

        expect(saved).toContain(unrelated);
        expect(saved).toContain(otherApp);
    });
});

describe('run mode: the alarm flow on Android', () => {
    const runMode = (usage: string) => {
        const f = fixture(usage);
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

    it('passes the flow, and records it passed, when the alarm plays on the media stream', () => {
        const run = runMode('USAGE_MEDIA');

        expect(run.status, run.output).toBe(0);
        expect(run.record.at(-1)).toBe('result\tcooking/cookingAlarm\tpassed');
    });

    it('fails the flow, and records it failed, when the alarm plays on another stream', () => {
        const run = runMode('USAGE_NOTIFICATION_RINGTONE');

        expect(run.status, run.output).not.toBe(0);
        expect(run.output).toContain('ALARM STREAM CHECK FAILED');
        expect(run.record.at(-1)).toBe('result\tcooking/cookingAlarm\tfailed');
    });
});
