// @vitest-environment node
/**
 * LOCALEDOOR R9a: the runner hands the door's locale to every `maestro test` as `-e DEVICE_LOCALE=...`, and only when the
 * door named one, so a CI run (no door) leaves it unset and the flows' US branch runs.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from './maestroFlowYaml.js';

const SCRIPT = readFileSync(join(REPO_ROOT, 'packages/apps/commise/mobile/tests/e2e/runMaestroFlows.sh'), 'utf8');

/** The script's lines with their indent removed: every check below is one line at a time, never one regex over the file. */
const LINES = SCRIPT.split('\n').map((line) => line.trim());

/**
 * Any line that starts a maestro test command, whether or not it expands the fixture arguments. Every call goes through
 * `maestro_test_flow`, the one place that starts `maestro test` (901-A1), so a call site is a line that starts with it.
 */
const isMaestroTestCommand = (line: string): boolean => line.startsWith('maestro_test_flow ');

const expandsFixtureArgs = (line: string): boolean => line.includes('MAESTRO_FIXTURE_ENV_ARGS');

describe('runMaestroFlows.sh shard-selection prints the spine of its plan', () => {
    it('prints spine=auth/loginFlow, read from the FLOW_PLAN spine label so no caller keeps its own copy', () => {
        const result = spawnSync(
            '/bin/bash',
            [join(REPO_ROOT, 'packages/apps/commise/mobile/tests/e2e/runMaestroFlows.sh'), 'shard-selection', '1', '1'],
            { encoding: 'utf8', env: { ...process.env, MAESTRO_PLATFORM: 'android', MAESTRO_LOCAL: '1' } },
        );

        expect(result.status, result.stderr).toBe(0);
        expect(result.stdout.split('\n').filter((line) => line.startsWith('spine='))).toEqual(['spine=auth/loginFlow']);
    });
});

describe('runMaestroFlows.sh and DEVICE_LOCALE', () => {
    /** The fixture arguments the runner's own function builds, with no fixture file, one argument per line. */
    const fixtureArgs = (deviceLocale: string | undefined): string[] => {
        const script = join(REPO_ROOT, 'packages/apps/commise/mobile/tests/e2e/runMaestroFlows.sh');
        const result = spawnSync(
            '/bin/bash',
            [
                '-c',
                `source "$1"; maestro_load_fixture_env_args; printf '%s\\n' \${MAESTRO_FIXTURE_ENV_ARGS[@]+"\${MAESTRO_FIXTURE_ENV_ARGS[@]}"}`,
                'bash',
                script,
            ],
            {
                encoding: 'utf8',
                env: {
                    ...process.env,
                    MAESTRO_FIXTURE_ENV_FILE: '/nonexistent/fixtureEnv',
                    MAESTRO_DEVICE_LOCALE: deviceLocale,
                },
            },
        );

        expect(result.status, result.stderr).toBe(0);

        return result.stdout.split('\n').filter((line) => line !== '');
    };

    it('adds -e DEVICE_LOCALE from MAESTRO_DEVICE_LOCALE to the fixture arguments, even with no fixture file', () => {
        expect(fixtureArgs('en-GB')).toEqual(['-e', 'DEVICE_LOCALE=en-GB']);
    });

    it('adds nothing when MAESTRO_DEVICE_LOCALE is unset or empty', () => {
        expect(fixtureArgs(undefined)).toEqual([]);
        expect(fixtureArgs('')).toEqual([]);
    });

    it('loads the fixture arguments before the first maestro test command that expands them', () => {
        const load = LINES.indexOf('maestro_load_fixture_env_args');
        const first = LINES.findIndex(isMaestroTestCommand);

        expect(load).toBeGreaterThan(0);
        expect(first).toBeGreaterThan(0);
        expect(load).toBeLessThan(first);
    });

    it('expands the list in every maestro test command', () => {
        const commands = LINES.filter(isMaestroTestCommand);

        expect(commands.length).toBeGreaterThanOrEqual(2);
        expect(commands.filter((line) => !expandsFixtureArgs(line))).toEqual([]);
    });
});
