/**
 * The Maestro locale helper (LOCALEDOOR T4): the script that installs it from the pinned Maestro CLI's own jar and grants
 * it the permission, the jar path each host derives, and the refusals. This file may name the helper's commands
 * (`textSizeScan.test.ts`).
 */
import { describe, expect, it } from 'vitest';

import { createLocalAndroidHost } from '../androidHost.js';
import { makeLane, makeMacAndroidRig, makeRun, APK_PATH } from '../__fixtures__/macAndroidHostRig.js';
import type { CommandPort } from '../laneTypes.js';
import { helperInstallScript, maestroJarOf } from '../maestroLocaleHelper.js';

describe('helperInstallScript', () => {
    const script = helperInstallScript('/m/lib/maestro-client.jar', 'emulator-5560').split('\n');

    it('takes the APK out of the given jar into a temp folder that is removed on exit, never from the repository', () => {
        expect(script).toContain('dir="$(mktemp -d)"');
        expect(script).toContain('trap \'rm -rf "$dir"\' EXIT');
        expect(script).toContain('unzip -p /m/lib/maestro-client.jar maestro-app.apk >"$dir/maestro-app.apk"');
    });

    it('installs with replace, then grants CHANGE_CONFIGURATION, on the serial, in that order, and stops on a failure', () => {
        const install = script.indexOf('adb -s emulator-5560 install -r -t "$dir/maestro-app.apk"');
        const grant = script.indexOf(
            'adb -s emulator-5560 shell pm grant dev.mobile.maestro android.permission.CHANGE_CONFIGURATION',
        );

        expect(install).toBeGreaterThan(0);
        expect(grant).toBeGreaterThan(install);
        expect(script[0]).toBe('set -euo pipefail');
    });

    it.each([['emulator-5554 ; reboot'], ['sim'], ['emulator-55']])('refuses the serial %j', (serial) => {
        expect(() => helperInstallScript('/m/lib/maestro-client.jar', serial)).toThrow(/not plain/u);
    });

    it.each([['/m/lib/x.jar; rm -rf /'], ['/m/lib/maestro-client.zip'], ['']])('refuses the jar path %j', (jar) => {
        expect(() => helperInstallScript(jar, 'emulator-5560')).toThrow(/not plain/u);
    });
});

describe('maestroJarOf', () => {
    it('is the lib folder beside the pinned maestro executable', () => {
        expect(maestroJarOf('/Users/x/ksIos/maestro2110/bin/maestro')).toBe(
            '/Users/x/ksIos/maestro2110/lib/maestro-client.jar',
        );
    });
});

describe('the Mac host installs the helper from the Mac Maestro', () => {
    it('runs the script over ssh with the jar of the Maestro the Mac lanes run, after the Android env', async () => {
        const { host, lines } = makeMacAndroidRig();
        await host.prepare(makeRun(), APK_PATH, 'abc123');

        await host.installLocaleHelper(makeLane().device);

        const line = (lines.at(-1) ?? '').replace(/\\/gu, '');
        expect(line).toContain('unzip -p /Users/x/ksIos/maestro2110/lib/maestro-client.jar maestro-app.apk');
        expect(line).toContain('adb -s emulator-5556 install -r -t');
        expect(line.indexOf('ksAndroid/env.sh')).toBeGreaterThan(-1);
        expect(line.indexOf('ksAndroid/env.sh')).toBeLessThan(line.indexOf('unzip'));
    });

    it('fails when the Mac script fails', async () => {
        const { host } = makeMacAndroidRig({ failing: 'unzip -p' });
        await host.prepare(makeRun(), APK_PATH, 'abc123');

        await expect(host.installLocaleHelper(makeLane().device)).rejects.toThrow(/exit 1/u);
    });
});

describe('the local host installs the helper from the pinned Maestro on PATH', () => {
    function localHost(answers: {
        readonly maestro: { code: number; stdout: string };
        readonly install?: number;
        readonly noStderr?: boolean;
    }) {
        const ran: { command: string; args: readonly string[]; env: Record<string, string | undefined> | undefined }[] =
            [];
        const commands: CommandPort = {
            run: (command, args, options) => {
                ran.push({ command, args, env: options?.env });

                return Promise.resolve(
                    ran.length === 1
                        ? answers.maestro
                        : {
                              code: answers.install ?? 0,
                              stdout: '',
                              stderr: answers.noStderr === true ? undefined : 'adb: no device',
                          },
                );
            },
            spawnDetached: () => ({ pid: 1 }),
            killGroup: () => undefined,
            sleep: () => Promise.resolve(),
            readFile: () => undefined,
        };
        const host = createLocalAndroidHost({
            commands,
            avd: 'avd',
            localMaestro: '/x/localMaestro.sh',
            environment: { PATH: '/pin/bin' },
            apk: '/a.apk',
            laneCost: { cpus: 1, memBytes: 1 },
        });

        return { host, ran };
    }

    it('resolves maestro in the run environment and installs from the jar beside it', async () => {
        const { host, ran } = localHost({ maestro: { code: 0, stdout: '/opt/maestro2110/bin/maestro\n' } });

        await host.installLocaleHelper('emulator-5560');

        expect(ran[0]?.args.join(' ')).toContain('command -v maestro');
        expect(ran[0]?.env).toEqual({ PATH: '/pin/bin' });
        expect(ran[1]?.args.at(-1)).toContain('unzip -p /opt/maestro2110/lib/maestro-client.jar maestro-app.apk');
        expect(ran[1]?.env).toEqual({ PATH: '/pin/bin' });
    });

    it('says so when no maestro is on PATH, and runs no install', async () => {
        const { host, ran } = localHost({ maestro: { code: 1, stdout: '' } });

        await expect(host.installLocaleHelper('emulator-5560')).rejects.toThrow(/no maestro on PATH/u);
        expect(ran).toHaveLength(1);
    });

    it.each([
        ['exits non-zero', { code: 1, stdout: 'x' }],
        ['prints nothing', { code: 0, stdout: '' }],
    ])('says no maestro is on PATH when the lookup %s', async (_name, maestro) => {
        const { host, ran } = localHost({ maestro });

        await expect(host.installLocaleHelper('emulator-5560')).rejects.toThrow(/no maestro on PATH/u);
        expect(ran).toHaveLength(1);
    });

    it('names the failure without the word undefined when the install printed no stderr', async () => {
        const { host } = localHost({
            maestro: { code: 0, stdout: '/opt/m/bin/maestro\n' },
            install: 1,
            noStderr: true,
        });

        await expect(host.installLocaleHelper('emulator-5560')).rejects.toThrow(/^(?!.*undefined).*failed:/su);
    });

    it('fails with the serial and the adb text when the install exits non-zero', async () => {
        const { host } = localHost({ maestro: { code: 0, stdout: '/opt/m/bin/maestro\n' }, install: 1 });

        await expect(host.installLocaleHelper('emulator-5560')).rejects.toThrow(/emulator-5560.*adb: no device/su);
    });
});
