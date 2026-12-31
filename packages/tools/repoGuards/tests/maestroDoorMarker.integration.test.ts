/**
 * The runner starts a device run only through the door (901-A1, staff ruling A1-2). The check sits at the one place that
 * calls `maestro test`, so every query mode the door and CI use (`shard-selection`, `pack`, `exclusions`, `platforms`)
 * still works without the marker. Each case names the mutant it kills.
 */
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const SCRIPT = join(REPO_ROOT, 'packages/apps/commise/mobile/tests/e2e/runMaestroFlows.sh');

let dir = '';
let log = '';

beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'maestro-door-'));
    log = join(dir, 'calls.log');
    // A `maestro` that records each call: the refusal must come before it is ever reached.
    writeFileSync(join(dir, 'maestro'), `#!/usr/bin/env bash\necho "$@" >> "${log}"\nexit 0\n`, 'utf8');
    chmodSync(join(dir, 'maestro'), 0o755);
});

beforeEach(() => {
    rmSync(log, { force: true });
});

afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
});

/** The environment with the door's two variables removed. */
const envWithoutDoor = () =>
    Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'GITHUB_ACTIONS' && k !== 'MAESTRO_DOOR_RUN'));

/**
 * The commands of a shell script that can start a Maestro run. Continuation lines are joined, each line is split into
 * its commands (on `;`, `&&`, `||` and `|`), and a command is flagged when it has `maestro` and `test` as words, uses
 * a quoted or braced variable as the command word before `test`, hands `maestro` to `xargs` or `eval`, aliases it, or
 * passes `"$@"` on to it. Comments and echoed sentences are skipped. A false positive (a message or a heredoc) fails
 * safe: the single-call-site test then fails and a person looks.
 */
function maestroStartLines(source: string): string[] {
    return source
        .replace(/\\\n\s*/gu, ' ')
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('#'))
        .flatMap((line) => line.split(/;|&&|\|\|?/u))
        .map((command) => command.trim())
        .filter((command) => {
            if (/^(echo|printf)\b/u.test(command)) {
                return false;
            }

            return (
                (/\bmaestro\b/u.test(command) && /\btest\b/u.test(command)) ||
                /^["']?\$\{?[\w[\]@*]+\}?["']?\s+test\b/u.test(command) ||
                /\b(xargs|eval)\b.*\bmaestro\b/u.test(command) ||
                /\balias\b.*\bmaestro\b/u.test(command) ||
                /\bmaestro\s+"\$@"/u.test(command)
            );
        });
}

/** Run the script with the door's two variables removed, then any given back. */
function runScript(args: readonly string[], env: Record<string, string> = {}) {
    const rest = envWithoutDoor();

    return spawnSync('/bin/bash', [SCRIPT, ...args], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        env: { ...rest, PATH: `${dir}:${process.env['PATH'] ?? ''}`, ...env },
    });
}

/** Source the script and call `maestro_test_flow`, the one place that starts a device run. */
function callTestFlow(env: Record<string, string>) {
    const rest = envWithoutDoor();

    return spawnSync(
        '/bin/bash',
        ['-c', `source "${SCRIPT}"; device_args=(); maestro_test_flow -e APP_ID=x some.yaml`],
        {
            cwd: REPO_ROOT,
            encoding: 'utf8',
            env: { ...rest, PATH: `${dir}:${process.env['PATH'] ?? ''}`, ...env },
        },
    );
}

const callsMade = (): string => {
    try {
        return readFileSync(log, 'utf8');
    } catch {
        return '';
    }
};

describe('the runner starts a device run only through the door', () => {
    it('refuses to call maestro with neither the door marker nor GITHUB_ACTIONS, naming the door', () => {
        // mutant: the check removed
        const result = callTestFlow({});
        expect(result.status).not.toBe(0);
        expect(`${result.stdout}${result.stderr}`).toMatch(/only through the door/u);
        expect(callsMade()).toBe('');
    });

    it('calls maestro once the door marker is set, and in CI', () => {
        const envs: Record<string, string>[] = [{ MAESTRO_DOOR_RUN: '1' }, { GITHUB_ACTIONS: 'true' }];

        for (const env of envs) {
            rmSync(log, { force: true });
            const result = callTestFlow(env);
            expect(result.status).toBe(0);
            expect(callsMade()).toContain('test -e APP_ID=x some.yaml');
        }
    });

    it('refuses run mode with neither variable, before any device work', () => {
        const result = runScript([], { MAESTRO_PLATFORM: 'android' });
        expect(result.status).not.toBe(0);
        expect(`${result.stdout}${result.stderr}`).toMatch(/only through the door/u);
        expect(callsMade()).toBe('');
    });

    it('refuses the one-flow mode too: run-one reaches the same loop', () => {
        const result = runScript(['run-one', 'recipes/rating'], { MAESTRO_PLATFORM: 'android' });
        expect(result.status).not.toBe(0);
        expect(`${result.stdout}${result.stderr}`).toMatch(/only through the door/u);
    });

    it('still answers the query modes with neither variable (mutant: the check moved to the top of the script)', () => {
        const platforms = runScript(['platforms']);
        expect(platforms.status).toBe(0);
        expect(`${platforms.stdout}${platforms.stderr}`).not.toMatch(/only through the door/u);

        const exclusions = runScript(['exclusions', 'android']);
        expect(`${exclusions.stdout}${exclusions.stderr}`).not.toMatch(/only through the door/u);
        expect(exclusions.status).toBe(0);

        const selection = runScript(['shard-selection', '1', '1'], { MAESTRO_PLATFORM: 'android', MAESTRO_LOCAL: '1' });
        expect(`${selection.stdout}${selection.stderr}`).not.toMatch(/only through the door/u);
        expect(selection.status).toBe(0);
        expect(selection.stdout).toContain('flow=');

        const pack = runScript(['pack', 'android', '1', '1', 'recipes/rating'], { MAESTRO_LOCAL: '1' });
        expect(`${pack.stdout}${pack.stderr}`).not.toMatch(/only through the door/u);
        expect(pack.status).toBe(0);
    });

    it('has exactly one place that starts `maestro test`, so no later device path can skip the check', () => {
        const callSites = maestroStartLines(readFileSync(SCRIPT, 'utf8'));
        expect(callSites).toHaveLength(1);
        expect(callSites[0]).toContain('device_args');
    });

    it.each([
        ['a plain call', 'maestro test flow.yaml'],
        ['the option before test', 'maestro --device x test flow.yaml'],
        ['command', 'command maestro test flow.yaml'],
        ['a timeout wrapper', 'timeout 600 maestro test flow.yaml'],
        ['a variable for the binary', '"$bin" test flow.yaml'],
        ['a quoted variable of any name', '"$tool" test flow.yaml'],
        ['a braced array element', '"${cmd[@]}" test flow.yaml'],
        ['a continuation', 'maestro \\\n    test flow.yaml'],
        ['xargs', 'ls | xargs maestro --flag'],
        ['eval', 'eval "maestro $args"'],
        ['a compound line after echo', 'echo x; maestro test flow.yaml'],
        ['a compound line after printf', 'printf y && maestro test flow.yaml'],
        ['an or list', 'true || maestro test flow.yaml'],
        ['a pipe', 'echo x | maestro test flow.yaml'],
        ['an alias', "alias m='maestro'"],
        ['a wrapper that passes its arguments on', '    maestro "$@"'],
    ])('the single-call-site search flags %s', (_name, line) => {
        expect(maestroStartLines(`${line}\n`).length).toBeGreaterThan(0);
    });

    it('the single-call-site search leaves a comment and an echoed sentence alone', () => {
        expect(maestroStartLines("# maestro test is here\necho 'the maestro test failed'\n")).toEqual([]);
    });
});
