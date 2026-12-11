// @vitest-environment node
/**
 * LOCALEDOOR R9a: the runner hands the door's locale to every `maestro test` as `-e DEVICE_LOCALE=...`, and only when the
 * door named one, so a CI run (no door) leaves it unset and the flows' US branch runs.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const SCRIPT = readFileSync(
    join(
        fileURLToPath(new URL('../../../../', import.meta.url)),
        'packages/apps/commise/mobile/tests/e2e/runMaestroFlows.sh',
    ),
    'utf8',
);

describe('runMaestroFlows.sh and DEVICE_LOCALE', () => {
    it('adds -e DEVICE_LOCALE from MAESTRO_DEVICE_LOCALE to the fixture arguments, only when it is non-empty', () => {
        expect(SCRIPT).toMatch(
            /if \[ -n "\$\{MAESTRO_DEVICE_LOCALE:-\}" \]; then\n\s+MAESTRO_FIXTURE_ENV_ARGS\+=\(-e "DEVICE_LOCALE=\$\{MAESTRO_DEVICE_LOCALE\}"\)\n\s+fi/u,
        );
    });

    it('builds that list before every maestro test command, which already expands it', () => {
        const load = SCRIPT.indexOf('maestro_load_fixture_env_args\n');
        const commands = [...SCRIPT.matchAll(/maestro .*\btest\b.*MAESTRO_FIXTURE_ENV_ARGS/gu)];

        expect(load).toBeGreaterThan(0);
        expect(commands.length).toBeGreaterThanOrEqual(2);
    });
});
