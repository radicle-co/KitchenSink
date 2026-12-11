// @vitest-environment node
/**
 * LOCALEDOOR R9a: the runner hands the door's locale to every `maestro test` as `-e DEVICE_LOCALE=...`, and only when the
 * door named one, so a CI run (no door) leaves it unset and the flows' US branch runs.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from './maestroFlowYaml.js';

const SCRIPT = readFileSync(join(REPO_ROOT, 'packages/apps/commise/mobile/tests/e2e/runMaestroFlows.sh'), 'utf8');

const PLANNING = readFileSync(join(REPO_ROOT, 'packages/tools/local-sandbox/src/maestroLanes/lanePlanning.ts'), 'utf8');

describe('the door copy of the runner spine', () => {
    it('holds exactly the spine flows of the runner FLOW_PLAN, so the en-DE selection check cannot drift from it', () => {
        const plan = /^FLOW_PLAN="([^"]*)"/mu.exec(SCRIPT)?.[1] ?? '';
        const spine = plan
            .split('\n')
            .filter((line) => line.startsWith('spine:'))
            .map((line) => line.slice('spine:'.length));
        const copy = [
            ...(/SPINE_FLOWS: readonly string\[\] = \[([^\]]*)\]/u.exec(PLANNING)?.[1] ?? '').matchAll(/'([^']+)'/gu),
        ].map((match) => match[1]);

        expect(spine.length).toBeGreaterThan(0);
        expect(copy).toEqual(spine);
    });
});

/** The script's lines with their indent removed: every check below is one line at a time, never one regex over the file. */
const LINES = SCRIPT.split('\n').map((line) => line.trim());

/** Any line that starts a maestro test command, whether or not it expands the fixture arguments. */
const isMaestroTestCommand = (line: string): boolean => line.startsWith('maestro ') && line.includes(' test ');

const expandsFixtureArgs = (line: string): boolean => line.includes('MAESTRO_FIXTURE_ENV_ARGS');

describe('runMaestroFlows.sh and DEVICE_LOCALE', () => {
    it('adds -e DEVICE_LOCALE from MAESTRO_DEVICE_LOCALE to the fixture arguments, only when it is non-empty', () => {
        const guard = LINES.indexOf('if [ -n "${MAESTRO_DEVICE_LOCALE:-}" ]; then');

        expect(guard).toBeGreaterThan(-1);
        expect(LINES.slice(guard + 1, guard + 3)).toEqual([
            'MAESTRO_FIXTURE_ENV_ARGS+=(-e "DEVICE_LOCALE=${MAESTRO_DEVICE_LOCALE}")',
            'fi',
        ]);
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
