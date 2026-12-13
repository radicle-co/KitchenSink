/**
 * The runner's ALARM STREAM CHECK (Android AE8, S3a U5b): while the `cooking/cookingAlarm` flow runs on Android, the
 * runner starts `androidAlarmAudioCheck.sh` on the lane's emulator, and a check that fails fails the flow. Mutation lens:
 * a runner that never starts it, starts it for another flow or platform, ignores its verdict, or lets a failed flow wait
 * out the check's whole timeout, each fails a row here.
 *
 * Executed as real `bash` with `adb` and `maestro` replaced by stubs on `PATH`; the check script itself is the real one.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it } from 'vitest';

const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const SCRIPT = join(REPO_ROOT, 'packages/apps/commise/mobile/tests/e2e/runMaestroFlows.sh');
const APP_ID = 'io.commise.mobile';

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
    stub('maestro', 'exit 0');

    return { dir, calls };
}

/** Source the runner and run `body` in its shell. */
function inRunner(f: Fixture, body: string, env: Readonly<Record<string, string>> = {}) {
    const inherited: Record<string, string | undefined> = { ...process.env };

    for (const name of ['MAESTRO_SCREEN_RECORD', 'MAESTRO_PLATFORM', 'ANDROID_SERIAL', 'MAESTRO_LOCAL']) {
        delete inherited[name];
    }

    const started = Date.now();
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

        const run = spawnSync('bash', [CHECK, 'emulator-5556', APP_ID, '5'], {
            encoding: 'utf8',
            timeout: 20_000,
            env: { ...process.env, PATH: `${f.dir}:${process.env['PATH'] ?? ''}` },
        });

        expect(run.status, `${run.stdout}${run.stderr}`).toBe(3);
        expect(run.stderr).toContain('FAIL: the emulator emulator-5556 is not reachable');
    });
});
