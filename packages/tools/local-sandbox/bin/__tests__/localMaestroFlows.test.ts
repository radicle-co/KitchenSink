/**
 * `local:maestro flows` calls the ready gate (the door's own, through its `ready-gate` subcommand) before any step, and
 * sets `MAESTRO_DOOR_RUN` only after the gate passed (901-A1, staff ruling A1-7). It writes no stamp and no ledger.
 *
 * Each case sources the REAL script in a fresh `bash`, with a fake `npm` that answers the gate and a first step that
 * records itself and stops the run. Nothing here touches a device, a network or AWS.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url));
const SCRIPT = path.join(REPO_ROOT, 'packages/tools/local-sandbox/bin/localMaestro.sh');

/**
 * Run `local_maestro_main flows <flow>` with a gate that answers `gateExit`. The first provisioning step is replaced by a
 * recorder that notes the marker it sees and fails, so the run ends there.
 *
 * @sideEffect Spawns `bash` and writes under the OS temp directory.
 */
function flowsRun(gateExit: number, env: Readonly<Record<string, string>> = {}) {
    const root = mkdtempSync(path.join(tmpdir(), 'localMaestroFlows-'));
    const bin = path.join(root, 'bin');
    const calls = path.join(root, 'calls.log');

    mkdirSync(bin);
    writeFileSync(calls, '');
    writeFileSync(
        path.join(bin, 'npm'),
        `#!/usr/bin/env bash\necho "npm $*" >> "${calls}"\ncase "$*" in *ready-gate*) exit ${String(gateExit)} ;; esac\nexit 0\n`,
    );
    chmodSync(path.join(bin, 'npm'), 0o755);

    const body = [
        `source "${SCRIPT}"`,
        `local_maestro_stack_env() { echo "step marker=\${MAESTRO_DOOR_RUN:-unset} diagnosis=\${MAESTRO_DIAGNOSIS:-unset}" >> "${calls}"; return 1; }`,
        'local_maestro_flows() { echo "recipes/oneFlow"; }',
        'local_maestro_main flows recipes/oneFlow',
    ].join('\n');
    const result = spawnSync('/bin/bash', ['-c', body], {
        env: { ...process.env, PATH: `${bin}:${process.env['PATH'] ?? ''}`, MAESTRO_DOOR_RUN: '', ...env },
        encoding: 'utf8',
    });

    return {
        status: result.status,
        calls: readFileSync(calls, 'utf8').split('\n').filter(Boolean),
        stderr: result.stderr,
    };
}

describe('local:maestro flows: the ready gate comes first', () => {
    it('refuses with the gate: a non-zero exit and no step runs', () => {
        const { status, calls } = flowsRun(2);

        expect(status).not.toBe(0);
        expect(calls.filter((call) => call.startsWith('step'))).toEqual([]);
        expect(calls.some((call) => /ready-gate.*--flows recipes\/oneFlow/u.test(call))).toBe(true);
    });

    it('runs the existing steps once the gate passed, with the door marker set', () => {
        const { calls } = flowsRun(0);

        expect(calls.filter((call) => call.startsWith('step'))).toEqual(['step marker=1 diagnosis=unset']);
    });

    it('sets the marker only after the gate: the gate itself sees none', () => {
        const root = mkdtempSync(path.join(tmpdir(), 'localMaestroFlowsMarker-'));
        const bin = path.join(root, 'bin');
        const calls = path.join(root, 'calls.log');

        mkdirSync(bin);
        writeFileSync(calls, '');
        writeFileSync(
            path.join(bin, 'npm'),
            `#!/usr/bin/env bash\ncase "$*" in *ready-gate*) echo "gate marker=\${MAESTRO_DOOR_RUN:-unset}" >> "${calls}" ;; esac\nexit 0\n`,
        );
        chmodSync(path.join(bin, 'npm'), 0o755);
        spawnSync(
            '/bin/bash',
            [
                '-c',
                `source "${SCRIPT}"\nlocal_maestro_stack_env() { return 1; }\nlocal_maestro_flows() { echo x; }\nlocal_maestro_main flows x`,
            ],
            {
                env: { ...process.env, PATH: `${bin}:${process.env['PATH'] ?? ''}`, MAESTRO_DOOR_RUN: '' },
                encoding: 'utf8',
            },
        );

        expect(readFileSync(calls, 'utf8').trim()).toBe('gate marker=unset');
    });

    it('does not gate the other commands: reset reaches its steps without a gate call', () => {
        const root = mkdtempSync(path.join(tmpdir(), 'localMaestroFlowsReset-'));
        const bin = path.join(root, 'bin');
        const calls = path.join(root, 'calls.log');

        mkdirSync(bin);
        writeFileSync(calls, '');
        writeFileSync(path.join(bin, 'npm'), `#!/usr/bin/env bash\necho "npm $*" >> "${calls}"\nexit 0\n`);
        chmodSync(path.join(bin, 'npm'), 0o755);
        spawnSync(
            '/bin/bash',
            ['-c', `source "${SCRIPT}"\nlocal_maestro_stack_env() { return 1; }\nlocal_maestro_main reset`],
            { env: { ...process.env, PATH: `${bin}:${process.env['PATH'] ?? ''}` }, encoding: 'utf8' },
        );

        expect(readFileSync(calls, 'utf8')).not.toContain('ready-gate');
    });
});
