/**
 * The decisions `bin/localMaestro.sh` makes before it touches a device: which flows run, that every device call is
 * pinned to the emulator this runner owns, how the Clerk keys are held, and that nothing after the key read can reach
 * real AWS.
 *
 * Each case sources the REAL script (and through it CI's `runMaestroFlows.sh`) in a fresh `bash`, with fake `adb`,
 * `maestro` and `aws` binaries first on `PATH`. Nothing here touches a device, a network or AWS.
 */
import { spawn, spawnSync } from 'node:child_process';
import {
    chmodSync,
    existsSync,
    linkSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    statSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { STACK_ENV_KEYS } from '../../src/stackEnv.js';

const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url));
const SCRIPT = path.join(REPO_ROOT, 'packages/tools/local-sandbox/bin/localMaestro.sh');

/** The values the fake `aws` hands back. Distinctive, so a leak into any output is unmistakable. */
const FAKE_PUBLISHABLE = 'pk_test_FAKEPUBLISHABLEaaaa';
const FAKE_SECRET = 'sk_test_FAKESECRETzzzz';

interface Sandbox {
    readonly bin: string;
    readonly calls: string;
    readonly state: string;
}

/**
 * A temp directory holding fake `adb`, `maestro` and `aws` that append their argv (one call per line) to a log.
 *
 * @sideEffect Creates files under the OS temp directory.
 */
function makeSandbox(): Sandbox {
    const root = mkdtempSync(path.join(tmpdir(), 'localMaestro-'));
    const bin = path.join(root, 'bin');
    const calls = path.join(root, 'calls.log');

    mkdirSync(bin);
    writeFileSync(calls, '');

    for (const tool of ['adb', 'maestro', 'emulator']) {
        writeFileSync(path.join(bin, tool), `#!/usr/bin/env bash\necho "${tool} $*" >> "${calls}"\n`);
        chmodSync(path.join(bin, tool), 0o755);
    }

    // The fake AWS CLI records its argv AND the AWS environment it was given, then answers the Clerk secret.
    writeFileSync(
        path.join(bin, 'aws'),
        [
            '#!/usr/bin/env bash',
            `echo "aws $* endpoint=\${AWS_ENDPOINT_URL:-unset}" >> "${calls}"`,
            `printf '%s' '{"PUBLISHABLE_KEY":"${FAKE_PUBLISHABLE}","SECRET_KEY":"${FAKE_SECRET}","WEBHOOK_SIGNING_SECRET":"whsec_x"}'`,
            '',
        ].join('\n'),
    );
    chmodSync(path.join(bin, 'aws'), 0o755);

    return { bin, calls, state: path.join(root, 'state') };
}

/**
 * Source the script and run `body` after it.
 *
 * @sideEffect Spawns `bash`.
 */
const DEFAULT_STACK_FACTS: Readonly<Record<string, string>> = {
    E2E_SEED_RECIPE_URL: 'http://localhost:3000',
    E2E_SEED_IDENTITY_URL: 'http://localhost:3001',
    E2E_SEED_FOOD_URL: 'http://localhost:3002',
    LOCAL_MAESTRO_LOCALSTACK: 'http://localhost:4566',
    LOCAL_MAESTRO_RECIPES_CONTAINER: 'local-sandbox-recipes',
    LOCAL_MAESTRO_POSTGRES_PORT: '5432',
};

function run(sandbox: Sandbox, body: string, env: Readonly<Record<string, string>> = {}) {
    const result = spawnSync('bash', ['-c', `source "${SCRIPT}"\n${body}`], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        env: {
            PATH: `${sandbox.bin}:${process.env['PATH'] ?? ''}`,
            HOME: process.env['HOME'] ?? '',
            LOCAL_MAESTRO_STATE_DIR: sandbox.state,
            // The facts `local_maestro_stack_env` exports for the default stack. No function states a default, so a
            // case that does not start from the running stack's own values is given the default stack's here.
            ...DEFAULT_STACK_FACTS,
            ...env,
        },
    });

    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe('local_maestro_flows — which flows a command runs', () => {
    /**
     * REWRITTEN 2026-10-29. It used to assert "nothing added or dropped"; five flows (`MAESTRO_SANDBOX_ONLY_FLOWS`) need
     * the deployed sandbox (four its food catalog and verification worker, `auth/loginFlow` its Clerk instance's Google
     * sign-in), which the local stack cannot run. They are dropped from
     * the LOCAL list ON PURPOSE and named on stderr, never run to fail and never counted as passed. The deployed plan is
     * untouched (`maestroSandboxOnlyFlows.test.ts`), so this still asserts CI's order for everything else.
     */
    it('`flows` still runs a sandbox-only flow when it is NAMED - the developer asked for exactly that', () => {
        const result = run(makeSandbox(), 'local_maestro_flows flows recipes/pasteListSettle');

        expect(result.status).toBe(0);
        expect(result.stdout.trim()).toBe('recipes/pasteListSettle');
    });

    it('`flows` runs exactly the named flows, in the order given', () => {
        const result = run(makeSandbox(), 'local_maestro_flows flows recipes/create home');

        expect(result.status).toBe(0);
        expect(result.stdout.trim().split('\n')).toEqual(['recipes/create', 'home']);
    });

    it('accepts a flow named with its `.yaml` suffix, the way a shell completes it', () => {
        const result = run(makeSandbox(), 'local_maestro_flows flows recipes/create.yaml');

        expect(result.stdout.trim()).toBe('recipes/create');
    });

    it.each([
        ['a flow that does not exist', 'recipes/nope'],
        // Both of these name a file that EXISTS, so only the path rule refuses them.
        ['a path that climbs out of the flows directory', '../.maestro/home'],
        ['a path with a `..` inside it', 'recipes/../home'],
        ['an absolute path', '/etc/passwd'],
        ['a sub-flow directory rather than a flow', 'recipes'],
    ])('refuses %s, and runs nothing', (_case, flow) => {
        const result = run(makeSandbox(), `local_maestro_flows flows recipes/create '${flow}'`);

        expect(result.status).not.toBe(0);
        expect(result.stdout).toBe('');
        expect(result.stderr).toContain(flow);
    });

    it('refuses `flows` with no flow named — an empty run is not a passing one', () => {
        const result = run(makeSandbox(), 'local_maestro_flows flows');

        expect(result.status).not.toBe(0);
        expect(result.stdout).toBe('');
    });
});

/**
 * REWRITTEN 2026-11-07 (the Maestro lanes): `all` and `changed` no longer run one emulator here. They hand over to
 * `maestro:lanes`, which selects (impact selector, or FULL_SUITE), filters for the local stack and packs the flows across
 * the lanes whose Clerk users exist. The selection those commands used to make is now the runner's (`flow:` keys,
 * `maestroFlowSelection.test.ts`, `maestroLaneEnv.integration.test.ts`) and the orchestrator's (`laneRun.test.ts`).
 */
describe('`all` and `changed` hand over to maestro:lanes', () => {
    const fakeNpm = (sandbox: Sandbox): void => {
        writeFileSync(
            path.join(sandbox.bin, 'npm'),
            `#!/usr/bin/env bash\necho "npm $* full=\${FULL_SUITE:-unset}" >> "${sandbox.calls}"\nexit 7\n`,
        );
        chmodSync(path.join(sandbox.bin, 'npm'), 0o755);
    };

    it.each([
        ['all', '1'],
        ['changed', 'unset'],
    ])('`%s` runs the Android lanes through the npm door (FULL_SUITE=%s), and returns their exit', (command, full) => {
        const sandbox = makeSandbox();
        fakeNpm(sandbox);

        const result = run(sandbox, `local_maestro_main ${command}`);

        expect(result.status).toBe(7);
        expect(readFileSync(sandbox.calls, 'utf8').trim()).toBe(
            `npm run maestro:lanes --workspace=@kitchensink/local-sandbox -- --platform android full=${full}`,
        );
    });

    it('`changed` keeps the caller’s FULL_SUITE=1', () => {
        const sandbox = makeSandbox();
        fakeNpm(sandbox);

        run(sandbox, 'local_maestro_main changed', { FULL_SUITE: '1' });

        expect(readFileSync(sandbox.calls, 'utf8')).toContain('full=1');
    });
});

/**
 * REWRITTEN 2026-11-07 (the Maestro lanes). The pin used to be two shell functions that shadowed `adb` and `maestro`.
 * The runner now names the device itself from `ANDROID_SERIAL` (`adb` reads it natively, and run mode hands `maestro`
 * `--device "$ANDROID_SERIAL"`), so a `maestro` shadow would pass `--device` twice. The pin is now the variable: set when
 * the script is sourced, to the literal serial, whatever the caller's environment says.
 */
describe('the device pin — ANDROID_SERIAL names emulator-5556, and nothing shadows adb or maestro', () => {
    it('reaches a bare `adb` call through the environment adb reads', () => {
        const sandbox = makeSandbox();

        writeFileSync(
            path.join(sandbox.bin, 'adb'),
            `#!/usr/bin/env bash\necho "adb serial=$ANDROID_SERIAL $*" >> "${sandbox.calls}"\n`,
        );
        run(sandbox, 'adb devices');

        expect(readFileSync(sandbox.calls, 'utf8').trim()).toBe('adb serial=emulator-5556 devices');
    });

    it('leaves `adb` and `maestro` as the binaries, so the runner adds the only --device', () => {
        const result = run(makeSandbox(), 'type -t adb; type -t maestro');

        expect(result.stdout.trim().split('\n')).toEqual(['file', 'file']);
    });

    it('is not overridable from the environment', () => {
        const result = run(makeSandbox(), 'printf "%s" "$ANDROID_SERIAL"', {
            ANDROID_SERIAL: 'emulator-5554',
            LOCAL_MAESTRO_SERIAL: 'emulator-5554',
        });

        expect(result.stdout).toBe('emulator-5556');
    });
});

describe('local_maestro_load_clerk_keys — the one read of real AWS', () => {
    it('exports both keys, and prints neither', () => {
        const sandbox = makeSandbox();
        const result = run(
            sandbox,
            'local_maestro_load_clerk_keys && [ "$CLERK_SECRET_KEY" = "' +
                FAKE_SECRET +
                '" ] && [ "$CLERK_PUBLISHABLE_KEY" = "' +
                FAKE_PUBLISHABLE +
                '" ] && echo exported',
        );

        expect(result.status).toBe(0);
        expect(result.stdout.trim()).toBe('exported');
        expect(result.stdout + result.stderr).not.toContain(FAKE_SECRET);
        expect(result.stdout + result.stderr).not.toContain(FAKE_PUBLISHABLE);
    });

    it('reads the sandbox Clerk secret only — never with a LocalStack endpoint in force', () => {
        const sandbox = makeSandbox();

        run(sandbox, 'local_maestro_load_clerk_keys', { AWS_ENDPOINT_URL: 'http://localhost:4566' });

        const calls = readFileSync(sandbox.calls, 'utf8').trim().split('\n');

        expect(calls).toHaveLength(1);
        expect(calls[0]).toContain('secretsmanager get-secret-value');
        expect(calls[0]).toContain('--secret-id kitchensink/sandbox/identity/keys');
        expect(calls[0]).toContain('endpoint=unset');
    });

    it('holds each key in an owner-only file, in an owner-only directory, outside the repository', () => {
        const sandbox = makeSandbox();

        run(sandbox, 'local_maestro_load_clerk_keys');

        const dir = path.join(sandbox.state, 'secrets');

        expect(statSync(dir).mode & 0o777).toBe(0o700);

        for (const file of ['clerkSecretKey', 'clerkPublishableKey']) {
            expect(statSync(path.join(dir, file)).mode & 0o777).toBe(0o600);
        }

        expect(readFileSync(path.join(dir, 'clerkSecretKey'), 'utf8').trim()).toBe(FAKE_SECRET);
    });

    it.each(['clerkSecretKey', 'clerkPublishableKey'])(
        'writes %s by a rename, so a second run never reads a half-written file',
        (file) => {
            // mutant: the key written straight onto its own name, which truncates it under a concurrent reader
            const sandbox = makeSandbox();
            const dir = path.join(sandbox.state, 'secrets');
            const witness = path.join(sandbox.state, 'witness');
            mkdirSync(dir, { recursive: true });
            writeFileSync(path.join(dir, file), '');
            linkSync(path.join(dir, file), witness);

            run(sandbox, 'local_maestro_load_clerk_keys');

            expect(readFileSync(witness, 'utf8')).toBe('');
            expect(readdirSync(dir).sort((a, b) => a.localeCompare(b))).toEqual([
                'clerkPublishableKey',
                'clerkSecretKey',
            ]);
        },
    );

    it.each([
        ['writing the secret key', `printf() { builtin printf "$@"; [ "$2" != '${FAKE_SECRET}' ]; }`],
        ['writing the publishable key', `printf() { builtin printf "$@"; [ "$2" != '${FAKE_PUBLISHABLE}' ]; }`],
        ['renaming the secret key', 'mv() { case "$3" in */clerkSecretKey) return 1 ;; esac; command mv "$@"; }'],
        [
            'renaming the publishable key',
            'mv() { case "$3" in */clerkPublishableKey) return 1 ;; esac; command mv "$@"; }',
        ],
    ])('fails and leaves no half-made key file when %s fails', (_step, sabotage) => {
        // mutant: no clean-up on the failure path, which leaves a key in a file named after a dead process
        const sandbox = makeSandbox();

        const result = run(sandbox, `${sabotage}; local_maestro_load_clerk_keys`);

        expect(result.status).not.toBe(0);
        expect(readdirSync(path.join(sandbox.state, 'secrets')).filter((name) => name.startsWith('.'))).toEqual([]);
    });

    it('reads AWS once — a second load uses the files it wrote', () => {
        const sandbox = makeSandbox();

        run(sandbox, 'local_maestro_load_clerk_keys');
        run(sandbox, 'local_maestro_load_clerk_keys');

        expect(readFileSync(sandbox.calls, 'utf8').trim().split('\n')).toHaveLength(1);
    });

    it('refuses a state directory inside the repository', () => {
        const sandbox = makeSandbox();
        const result = run(sandbox, 'local_maestro_load_clerk_keys', {
            LOCAL_MAESTRO_STATE_DIR: path.join(REPO_ROOT, 'packages/tools/local-sandbox/stateInRepo'),
        });

        expect(result.status).not.toBe(0);
        expect(readFileSync(sandbox.calls, 'utf8')).toBe('');
    });

    it('fails when the secret has no key, rather than exporting an empty one', () => {
        const sandbox = makeSandbox();

        writeFileSync(path.join(sandbox.bin, 'aws'), "#!/usr/bin/env bash\nprintf '%s' '{}'\n");
        chmodSync(path.join(sandbox.bin, 'aws'), 0o755);

        expect(run(sandbox, 'local_maestro_load_clerk_keys').status).not.toBe(0);
    });
});

describe('local_maestro_pin_aws — nothing after the key read can reach real AWS', () => {
    it('points every SDK client at LocalStack, with throwaway credentials, and drops the profile', () => {
        const result = run(
            makeSandbox(),
            'local_maestro_pin_aws && printf "%s|%s|%s|%s|%s|%s\\n" "$AWS_ENDPOINT_URL" "$AWS_ACCESS_KEY_ID" ' +
                '"$AWS_SECRET_ACCESS_KEY" "${AWS_PROFILE-unset}" "${AWS_SESSION_TOKEN-unset}" "$AWS_REGION"',
            { AWS_PROFILE: 'real', AWS_SESSION_TOKEN: 'real-token', AWS_ACCESS_KEY_ID: 'AKIAREAL' },
        );

        expect(result.stdout.trim()).toBe('http://localhost:4566|test|test|unset|unset|us-east-1');
    });
});

/**
 * ⛔ A dev bundle carries the app's `.env` files as modules that override `process.env`, so the bundle — not the
 * runner's environment — decides which backend the app talks to. The first proof run's bundle carried `.env.local`'s
 * deployed preview origins: the app read `recipe-pr-91` while the seeder wrote locally.
 */
describe('local_maestro_check_bundle_env — the bundle names only local origins', () => {
    const write = (sandbox: Sandbox, body: string): string => {
        const file = path.join(path.dirname(sandbox.calls), 'bundle.js');

        writeFileSync(file, body);

        return file;
    };

    // JSON is not safe to splice into generated code until the characters that can end a script or a line are escaped.
    const asJsLiteral = (value: unknown): string =>
        JSON.stringify(value).replace(
            /[<>\u2028\u2029]/gu,
            (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
        );

    const envModule = (name: string, entries: Record<string, string>): string =>
        `__d(function(){var _default = ${asJsLiteral(entries)};},1,[],${asJsLiteral(name)});\n`;

    it('passes a bundle whose env modules name only loopback origins', () => {
        const sandbox = makeSandbox();
        const file = write(
            sandbox,
            envModule('.env.development', {
                EXPO_PUBLIC_RECIPE_API_URL: 'http://localhost:3000',
                EXPO_PUBLIC_IDENTITY_API_URL: 'http://localhost:4000',
            }),
        );

        expect(run(sandbox, `local_maestro_check_bundle_env '${file}'`).status).toBe(0);
    });

    it('refuses a bundle that names a deployed origin, and says which', () => {
        const sandbox = makeSandbox();
        const file = write(
            sandbox,
            envModule('.env.development', { EXPO_PUBLIC_RECIPE_API_URL: 'http://localhost:3000' }) +
                envModule('.env.local', { EXPO_PUBLIC_RECIPE_API_URL: 'https://recipe-pr-91.commise.app' }),
        );
        const result = run(sandbox, `local_maestro_check_bundle_env '${file}'`);

        expect(result.status).not.toBe(0);
        expect(result.stderr).toContain('recipe-pr-91.commise.app');
    });

    it('refuses an empty bundle — nothing checked is not a pass', () => {
        const sandbox = makeSandbox();

        expect(run(sandbox, `local_maestro_check_bundle_env '${write(sandbox, '')}'`).status).not.toBe(0);
    });
});

/**
 * ⛔ The local identity database must resolve each pool user to the app-user id its Clerk `external_id` names
 * (`src/identityAlignment.ts`), or every owner-gated control is hidden on the cook's own recipes. The device's first
 * request is what would otherwise mint a fresh id, so the alignment has to run BEFORE the flows — and a failed
 * alignment must stop the run rather than leave five owner flows to fail one by one.
 */
describe('local_maestro_align_identities — the local identity agrees with Clerk before any flow runs', () => {
    const fakeNpx = (sandbox: Sandbox, exitCode: number): void => {
        writeFileSync(
            path.join(sandbox.bin, 'npx'),
            `#!/usr/bin/env bash\necho "npx $* shard=\${COMMISE_E2E_SHARD:-unset}" >> "${sandbox.calls}"\nexit ${exitCode}\n`,
        );
        chmodSync(path.join(sandbox.bin, 'npx'), 0o755);
    };

    it('runs the aligner for this run’s shard', () => {
        const sandbox = makeSandbox();
        fakeNpx(sandbox, 0);

        expect(run(sandbox, 'COMMISE_E2E_SHARD=1 local_maestro_align_identities').status).toBe(0);
        expect(readFileSync(sandbox.calls, 'utf8')).toContain(
            'npx tsx packages/tools/local-sandbox/bin/alignIdentities.ts shard=1',
        );
    });

    it('fails when the aligner fails', () => {
        const sandbox = makeSandbox();
        fakeNpx(sandbox, 1);

        expect(run(sandbox, 'local_maestro_align_identities').status).not.toBe(0);
    });

    it('runs after the pool reset and before the world is seeded and any flow runs', () => {
        const body = run(makeSandbox(), 'declare -f local_maestro_main').stdout;
        const at = (needle: string): number => body.indexOf(needle);

        expect(at('local_maestro_align_identities')).toBeGreaterThan(at('local_maestro_reset_pool'));
        expect(at('local_maestro_align_identities')).toBeLessThan(at('e2e-seed/src/provision.ts'));
        expect(at('local_maestro_align_identities')).toBeLessThan(at('maestro_run_flow_list'));
    });
});

/**
 * ADDED 2026-10-13: iOS has pool lanes of its own, so every seed and reset step names its platform. A local run is
 * the Android emulator, and it says so EXPLICITLY — an absent platform would default to android in the seed tools, but
 * a default is a decision nobody wrote down here, and `resetPool` refuses one outright.
 */
describe('the local run names its platform', () => {
    const fakeNpx = (sandbox: Sandbox): void => {
        writeFileSync(
            path.join(sandbox.bin, 'npx'),
            `#!/usr/bin/env bash\necho "npx $* platform=\${MAESTRO_PLATFORM:-unset}" >> "${sandbox.calls}"\nexit 0\n`,
        );
        chmodSync(path.join(sandbox.bin, 'npx'), 0o755);
    };

    it('⛔ resets the pool for android shard 1, with --platform on the command line', () => {
        const sandbox = makeSandbox();
        fakeNpx(sandbox);

        expect(run(sandbox, 'local_maestro_reset_pool').status).toBe(0);
        expect(readFileSync(sandbox.calls, 'utf8')).toContain(
            'resetPool.ts --tier maestro --platform android --shard 1',
        );
    });

    it('exports MAESTRO_PLATFORM=android for the seed tools, beside the shard', () => {
        const sandbox = makeSandbox();
        const result = run(
            sandbox,
            `local_maestro_seed_env '${sandbox.state}'; echo "$MAESTRO_PLATFORM $COMMISE_E2E_SHARD"`,
        );

        expect(result.stdout.trim().split('\n').at(-1)).toBe('android 1');
    });

    // `e2e-seed provision` reads its signer's entitlement from identity, so it refuses to start without this origin.
    it('points the seed tools at the local identity service', () => {
        const sandbox = makeSandbox();
        const result = run(sandbox, `local_maestro_seed_env '${sandbox.state}'; echo "$E2E_SEED_IDENTITY_URL"`);

        expect(result.stdout.trim().split('\n').at(-1)).toBe('http://localhost:3001');
    });
});

/**
 * ADDED 2026-10-27: a local run signs in users of its own (`E2E_POOL_NAMESPACE=local`). The shared pool's erasure
 * subjects are CI's, and the local stack runs no identity webhook to write a user's `external_id`; see `testPool.ts`.
 */
describe('the local run uses its own pool users', () => {
    const fakeNpx = (sandbox: Sandbox): void => {
        writeFileSync(
            path.join(sandbox.bin, 'npx'),
            `#!/usr/bin/env bash\necho "npx $* ns=\${E2E_POOL_NAMESPACE:-unset}" >> "${sandbox.calls}"\nexit 0\n`,
        );
        chmodSync(path.join(sandbox.bin, 'npx'), 0o755);
    };

    it('⛔ selects the local namespace for every seed tool', () => {
        const sandbox = makeSandbox();
        const result = run(sandbox, `local_maestro_seed_env '${sandbox.state}'; echo "$E2E_POOL_NAMESPACE"`);

        expect(result.stdout.trim().split('\n').at(-1)).toBe('local');
    });

    /**
     * REWRITTEN 2026-11-07 (owner ruling: delete only the id the run recorded). The lane's standing users come from
     * `poolAdmin --maestro-lane`, which no longer touches the erasure subject; the run makes its own subject through
     * `runUsers.ts`, which records the id in the state directory.
     */
    it('makes the lane’s standing users and the run’s own erasure subject, with the namespace in force', () => {
        const sandbox = makeSandbox();
        fakeNpx(sandbox);

        expect(
            run(sandbox, `local_maestro_seed_env '${sandbox.state}'; local_maestro_provision_lane_users`).status,
        ).toBe(0);
        expect(readFileSync(sandbox.calls, 'utf8').split('\n').filter(Boolean)).toEqual([
            'npx tsx packages/tools/e2e-fixtures/src/poolAdmin.ts --apply --maestro-lane --platform android --shard 1 ns=local',
            `npx tsx packages/tools/e2e-fixtures/src/runUsers.ts --create-run-erasure-subject --platform android --record ${sandbox.state}/runUsers.android.json ns=local`,
        ]);
    });

    it('provisions the users after the Clerk keys are loaded and before the pool is reset', () => {
        const body = run(makeSandbox(), 'declare -f local_maestro_main').stdout;
        const at = (needle: string): number => body.indexOf(needle);

        expect(at('local_maestro_provision_lane_users')).toBeGreaterThan(at('local_maestro_load_clerk_keys'));
        // The reset that matters is the first one AFTER the provisioning (an earlier one belongs to the `reset` command).
        const resetAfter = body.indexOf('local_maestro_reset_pool', at('local_maestro_provision_lane_users'));

        expect(resetAfter).toBeGreaterThan(at('local_maestro_provision_lane_users'));
        expect(resetAfter).toBeLessThan(at('local_maestro_align_identities'));
    });
});

/**
 * REWRITTEN 2026-11-19 (LS-PORT, TEST-CHANGE decisions/0044): the variable `LOCAL_MAESTRO_RECIPE_HOST_PORT` is gone.
 * The recipe host port comes from the stack's published ports, which `LOCAL_SANDBOX_HOST_PORTS=recipes=<port>` moves;
 * the door refuses the old variable by name. Old case to new case: "seeds against the moved host port, device keeps
 * :3000" is the first case below with the new source; "defaults to the service's own port" is unchanged; the refusal is
 * new.
 */
describe('a recipe host port something else holds', () => {
    it('seeds against the moved host port, while the device keeps addressing :3000', () => {
        const sandbox = makeSandbox();
        const result = run(
            sandbox,
            `local_maestro_seed_env '${sandbox.state}'; echo "$E2E_SEED_RECIPE_URL $LOCAL_MAESTRO_RECIPE_ORIGIN"`,
            { E2E_SEED_RECIPE_URL: 'http://localhost:3050' },
        );

        expect(result.stdout.trim().split('\n').at(-1)).toBe('http://localhost:3050 http://localhost:3000');
    });

    it('defaults to the service’s own port', () => {
        const sandbox = makeSandbox();
        const result = run(sandbox, `local_maestro_seed_env '${sandbox.state}'; echo "$E2E_SEED_RECIPE_URL"`);

        expect(result.stdout.trim().split('\n').at(-1)).toBe('http://localhost:3000');
    });

    it('refuses the old variable with one R9 line, and runs nothing after it', () => {
        const sandbox = makeSandbox();
        const result = run(sandbox, 'local_maestro_stack_env local:maestro', {
            LOCAL_MAESTRO_RECIPE_HOST_PORT: '3050',
        });

        expect(result.status).not.toBe(0);
        expect(result.stderr.trim()).toBe(
            'local:maestro refused: LOCAL_MAESTRO_RECIPE_HOST_PORT=3050 is gone. Unset it, and run local:up with ' +
                'LOCAL_SANDBOX_HOST_PORTS=recipes=3050 to move the recipe port.',
        );
        expect(result.stdout).toBe('');
        expect(readFileSync(sandbox.calls, 'utf8')).toBe('');
    });
});

describe("local_maestro_stack_env — the door's first step", () => {
    /** A fake `npx` that prints the given stackEnv output (and a `stack:` line on stderr), and records its argv. */
    function withStackEnv(sandbox: Sandbox, stdout: string, status = 0): void {
        writeFileSync(
            path.join(sandbox.bin, 'npx'),
            [
                '#!/usr/bin/env bash',
                `echo "npx $*" >> "${sandbox.calls}"`,
                "echo 'stack: local-sandbox-3100 (recipes 3110, identity 3111, food 3112) from /w' >&2",
                `printf '%s' '${stdout}'`,
                `exit ${String(status)}`,
                '',
            ].join('\n'),
        );
        chmodSync(path.join(sandbox.bin, 'npx'), 0o755);
    }

    const LINES =
        'MAESTRO_LOCAL_RECIPE_HOST_PORT=3110\nMAESTRO_LOCAL_IDENTITY_HOST_PORT=3111\n' +
        'MAESTRO_LOCAL_FOOD_HOST_PORT=3112\n' +
        'E2E_SEED_RECIPE_URL=http://localhost:3110\nLOCAL_MAESTRO_LOCALSTACK=http://localhost:4666\n' +
        'LOCAL_MAESTRO_WORKER_DATABASE_URL=postgres://u:p@localhost:5532/d?x=y\n';

    it('exports each accepted line whole, and asks stackEnv for this door', () => {
        const sandbox = makeSandbox();
        withStackEnv(sandbox, LINES);
        const result = run(
            sandbox,
            'local_maestro_stack_env local:maestro; echo "$MAESTRO_LOCAL_RECIPE_HOST_PORT ' +
                '$MAESTRO_LOCAL_IDENTITY_HOST_PORT $MAESTRO_LOCAL_FOOD_HOST_PORT $LOCAL_MAESTRO_LOCALSTACK ' +
                '$LOCAL_MAESTRO_WORKER_DATABASE_URL"',
        );

        expect(result.stdout.trim()).toBe('3110 3111 3112 http://localhost:4666 postgres://u:p@localhost:5532/d?x=y');
        expect(result.stderr).toContain('stack: local-sandbox-3100 (recipes 3110, identity 3111, food 3112) from /w');
        expect(readFileSync(sandbox.calls, 'utf8')).toContain('stackEnv.ts local:maestro');
    });

    it('seeds against the moved stack: a recipes=3050 override reaches the seed URL, the device keeps :3000', () => {
        const sandbox = makeSandbox();
        withStackEnv(sandbox, 'E2E_SEED_RECIPE_URL=http://localhost:3050\n');
        const result = run(
            sandbox,
            `local_maestro_stack_env local:maestro 2>/dev/null; local_maestro_seed_env '${sandbox.state}'; ` +
                'echo "$E2E_SEED_RECIPE_URL $LOCAL_MAESTRO_RECIPE_ORIGIN"',
        );

        expect(result.stdout.trim().split('\n').at(-1)).toBe('http://localhost:3050 http://localhost:3000');
    });

    it('refuses a key it does not accept, exports nothing after it, and fails the door', () => {
        const sandbox = makeSandbox();
        withStackEnv(sandbox, 'MAESTRO_LOCAL_RECIPE_HOST_PORT=3110\nPATH=/evil\nMAESTRO_LOCAL_FOOD_HOST_PORT=3112\n');
        const result = run(
            sandbox,
            'local_maestro_stack_env local:maestro; echo "[$PATH]" | grep -c evil; ' +
                'echo "${MAESTRO_LOCAL_FOOD_HOST_PORT-unset}"',
        );

        expect(result.stderr).toContain('stackEnv printed a key this door does not accept: PATH');
        expect(result.stdout.trim().split('\n')).toEqual(['0', 'unset']);
    });

    it('fails the door, exporting nothing, when stackEnv refuses', () => {
        const sandbox = makeSandbox();
        withStackEnv(sandbox, '', 1);
        const result = run(
            sandbox,
            'local_maestro_stack_env local:maestro || echo REFUSED; echo "${MAESTRO_LOCAL_RECIPE_HOST_PORT-unset}"',
        );

        expect(result.stdout.trim().split('\n')).toEqual(['REFUSED', 'unset']);
    });

    it('is the first step of the door: before the toolchain, the keys, the seed and any pool call', () => {
        const body = run(makeSandbox(), 'declare -f local_maestro_main').stdout;
        const at = (needle: string): number => body.indexOf(needle);

        expect(at('local_maestro_stack_env')).toBeGreaterThan(-1);

        for (const later of [
            'local_maestro_toolchain',
            'local_maestro_load_clerk_keys',
            'local_maestro_seed_env',
            'local_maestro_reset_pool',
        ]) {
            expect(at('local_maestro_stack_env')).toBeLessThan(at(later));
        }
    });

    it('accepts exactly the keys stackEnv prints (the two lists are held equal)', () => {
        const script = readFileSync(SCRIPT, 'utf8');
        const block =
            /local_maestro_stack_env\(\) \{[\s\S]*?case "\$key" in([\s\S]*?)\)\n\s+export/u.exec(script)?.[1] ?? '';
        const accepted = block
            .replace(/\\\n/gu, ' ')
            .split('|')
            .map((name) => name.trim())
            .filter((name) => name !== '');

        expect([...accepted].sort()).toEqual([...STACK_ENV_KEYS].sort());
    });
});

describe('local_maestro_provision_lane_users — what it may do to Clerk', () => {
    /** `npx` is faked so the test sees the command a real run would issue, and nothing is created or deleted. */
    function provision(env: Readonly<Record<string, string>>): string {
        const sandbox = makeSandbox();

        writeFileSync(path.join(sandbox.bin, 'npx'), `#!/usr/bin/env bash\necho "npx $*" >> "${sandbox.calls}"\n`);
        chmodSync(path.join(sandbox.bin, 'npx'), 0o755);

        const result = run(sandbox, 'local_maestro_provision_lane_users', env);

        expect(result.status).toBe(0);

        return readFileSync(sandbox.calls, 'utf8');
    }

    it('by default makes the lane users and the run’s erasure subject, and NO role users', () => {
        const calls = provision({});

        expect(calls).toContain('poolAdmin.ts --apply --maestro-lane --platform android --shard 1');
        expect(calls).toContain('runUsers.ts --create-run-erasure-subject --platform android --record ');
        expect(calls).not.toContain('--local-roles');
    });

    it('⛔ LOCAL_MAESTRO_REUSE_USERS=1 makes no lane user; the run still makes, and later deletes, its own subject', () => {
        const calls = provision({ LOCAL_MAESTRO_REUSE_USERS: '1' });

        expect(calls).not.toContain('poolAdmin');
        expect(calls).toContain('--create-run-erasure-subject');
    });

    it('LOCAL_MAESTRO_ROLE_USERS=1 adds the capacity-checked --local-roles step once', () => {
        const calls = provision({ LOCAL_MAESTRO_REUSE_USERS: '1', LOCAL_MAESTRO_ROLE_USERS: '1' });

        expect(calls.split('\n').filter((line) => line.includes('--local-roles'))).toHaveLength(1);
    });

    it('LOCAL_MAESTRO_ROLE_USERS=1 points the five read-only role lanes at the shared pool, and only then', () => {
        const sandbox = makeSandbox();
        const on = run(sandbox, 'local_maestro_seed_env /tmp/x; echo "ns=${E2E_ROLE_USERS_NAMESPACE:-unset}"', {
            LOCAL_MAESTRO_ROLE_USERS: '1',
        });
        const off = run(sandbox, 'local_maestro_seed_env /tmp/x; echo "ns=${E2E_ROLE_USERS_NAMESPACE:-unset}"');

        expect(on.stdout).toContain('ns=shared');
        expect(off.stdout).toContain('ns=unset');
    });

    it('anything but exactly 1 leaves both opt-ins off', () => {
        const calls = provision({ LOCAL_MAESTRO_REUSE_USERS: 'true', LOCAL_MAESTRO_ROLE_USERS: 'yes' });

        expect(calls).toContain('--maestro-lane');
        expect(calls).not.toContain('--local-roles');
    });
});

/**
 * The run's erasure subject exists only DURING a run (owner ruling 2026-11-06). REWRITTEN 2026-11-07 (owner ruling: "Record
 * the exact user id the run created, and at the end delete that id only, if it still exists. Never delete by pattern or by
 * email"): the cleanup trap deletes through `runUsers.ts --delete-run-users`, which reads the ids from the run's record, so
 * a failed run, an interrupt and a green run all delete exactly the user they made.
 */
describe('a local run deletes its erasure subject when it ends', () => {
    function withFakeNpx(): Sandbox {
        const sandbox = makeSandbox();

        writeFileSync(
            path.join(sandbox.bin, 'npx'),
            `#!/usr/bin/env bash\necho "npx $* ns=\${E2E_POOL_NAMESPACE:-unset}" >> "${sandbox.calls}"\nexit 0\n`,
        );
        chmodSync(path.join(sandbox.bin, 'npx'), 0o755);

        return sandbox;
    }

    it('deletes by the run’s record, with the local namespace in force', () => {
        const sandbox = withFakeNpx();

        expect(run(sandbox, `local_maestro_seed_env '${sandbox.state}'; local_maestro_delete_run_users`).status).toBe(
            0,
        );
        expect(readFileSync(sandbox.calls, 'utf8')).toContain(
            `runUsers.ts --delete-run-users --record ${sandbox.state}/runUsers.android.json ns=local`,
        );
    });

    it('⛔ never deletes by address: no poolAdmin command at the end of a run', () => {
        const sandbox = withFakeNpx();

        run(sandbox, `local_maestro_seed_env '${sandbox.state}'; local_maestro_delete_run_users`, {
            LOCAL_MAESTRO_REUSE_USERS: '1',
        });

        expect(readFileSync(sandbox.calls, 'utf8')).not.toContain('poolAdmin');
    });

    it('runs from the exit trap once the subject was asked for, and keeps the run’s own exit status', () => {
        const sandbox = withFakeNpx();
        const result = run(
            sandbox,
            `local_maestro_seed_env '${sandbox.state}'; LOCAL_MAESTRO_RUN_USERS_MADE=true; (exit 7); local_maestro_cleanup`,
        );

        expect(result.status).toBe(7);
        expect(readFileSync(sandbox.calls, 'utf8')).toContain('--delete-run-users');
    });

    it('does not touch Clerk when the run ended before it asked for the subject', () => {
        const sandbox = withFakeNpx();

        run(sandbox, `local_maestro_seed_env '${sandbox.state}'; (exit 3); local_maestro_cleanup`);

        expect(existsSync(sandbox.calls) ? readFileSync(sandbox.calls, 'utf8') : '').not.toContain('runUsers');
    });

    it('marks the subject as asked for BEFORE it creates it, so a failure part-way is still cleaned', () => {
        const body = run(makeSandbox(), 'declare -f local_maestro_provision_lane_users').stdout;

        expect(body.indexOf('LOCAL_MAESTRO_RUN_USERS_MADE=true')).toBeGreaterThanOrEqual(0);
        expect(body.indexOf('LOCAL_MAESTRO_RUN_USERS_MADE=true')).toBeLessThan(
            body.indexOf('--create-run-erasure-subject'),
        );
    });
});

describe('local_maestro_pin_cli — the Maestro on PATH is CI’s pin, not whichever one is installed', () => {
    /** The pin CI installs: the one `MAESTRO_VERSION` in `_ci-heavy.yml`. */
    const CI_PIN = /MAESTRO_VERSION:\s*'([0-9.]+)'/u.exec(
        readFileSync(path.join(REPO_ROOT, '.github/workflows/_ci-heavy.yml'), 'utf8'),
    )?.[1];

    /**
     * A fake Maestro distribution (`<dir>/bin/maestro`) that answers `--version` with `version`.
     *
     * @sideEffect Creates files under the OS temp directory.
     */
    function makeDist(root: string, name: string, version: string): string {
        const dir = path.join(root, name);

        mkdirSync(path.join(dir, 'bin'), { recursive: true });
        writeFileSync(path.join(dir, 'bin', 'maestro'), `#!/usr/bin/env bash\necho "${version}"\n`);
        chmodSync(path.join(dir, 'bin', 'maestro'), 0o755);

        return dir;
    }

    it('reads the pin from CI’s workflow, so the version is stated once', () => {
        expect(CI_PIN).toBeDefined();

        const result = run(makeSandbox(), 'local_maestro_ci_pin');

        expect(result.stdout.trim()).toBe(CI_PIN);
    });

    it('puts the pinned distribution first on PATH even when an older one is installed as ~/.maestro', () => {
        const sandbox = makeSandbox();
        const home = path.join(path.dirname(sandbox.bin), 'home');
        const stale = makeDist(home, '.maestro', '2.6.1');
        const pinned = makeDist(home, 'maestro2110', CI_PIN ?? '');
        const result = run(sandbox, 'local_maestro_pin_cli && type -P maestro && maestro --version', {
            HOME: home,
        });

        expect(result.status).toBe(0);
        expect(result.stdout.split('\n')[0]).toBe(path.join(pinned, 'bin', 'maestro'));
        expect(result.stdout).not.toContain(stale);
        expect(result.stdout).toContain(CI_PIN);
    });

    it('honours LOCAL_MAESTRO_DIST, and refuses it when it is the wrong version', () => {
        const sandbox = makeSandbox();
        const home = path.join(path.dirname(sandbox.bin), 'home');
        const wrong = makeDist(home, 'elsewhere', '2.6.1');
        const result = run(sandbox, 'local_maestro_pin_cli', { HOME: home, LOCAL_MAESTRO_DIST: wrong });

        expect(result.status).not.toBe(0);
        expect(result.stderr).toContain(String(CI_PIN));
    });

    it('fails, naming the pin, when no installed distribution is that version', () => {
        const sandbox = makeSandbox();
        const home = path.join(path.dirname(sandbox.bin), 'home');

        makeDist(home, '.maestro', '2.6.1');

        const result = run(sandbox, 'local_maestro_pin_cli', { HOME: home });

        expect(result.status).not.toBe(0);
        expect(result.stderr).toContain(String(CI_PIN));
        expect(result.stderr).toContain('2.6.1');
    });
});

describe('local_maestro_export_build_env — the APK build carries the public Clerk key CI’s build carries', () => {
    it('exports EXPO_PUBLIC_IDP_PUBLISHABLE_KEY from the loaded key, and prints nothing', () => {
        const result = run(
            makeSandbox(),
            'local_maestro_export_build_env && [ "$EXPO_PUBLIC_IDP_PUBLISHABLE_KEY" = "$CLERK_PUBLISHABLE_KEY" ] && echo same',
            { CLERK_PUBLISHABLE_KEY: FAKE_PUBLISHABLE },
        );

        expect(result.status).toBe(0);
        expect(result.stdout.trim()).toBe('same');
        expect(result.stderr).not.toContain(FAKE_PUBLISHABLE);
    });

    it('refuses to build with no key — the Google button would be missing', () => {
        const result = run(makeSandbox(), 'local_maestro_export_build_env', { CLERK_PUBLISHABLE_KEY: '' });

        expect(result.status).not.toBe(0);
    });

    it('refuses a key that is not a test publishable key, and never echoes it', () => {
        const live = 'pk_live_SHOULDNEVERBEUSED';
        const result = run(makeSandbox(), 'local_maestro_export_build_env', { CLERK_PUBLISHABLE_KEY: live });

        expect(result.status).not.toBe(0);
        expect(result.stdout + result.stderr).not.toContain(live);
    });

    it('is called by the APK build, ahead of expo prebuild', () => {
        const script = readFileSync(SCRIPT, 'utf8');
        const build = script.slice(script.indexOf('local_maestro_install_app()'));

        expect(build.indexOf('local_maestro_export_build_env')).toBeGreaterThan(-1);
        expect(build.indexOf('local_maestro_export_build_env')).toBeLessThan(build.indexOf('npx expo prebuild'));
    });
});

/**
 * ADDED 2026-11-07: a run never ADOPTS a shared service it did not start. Reusing another run's parse worker or queue
 * consumer is how one run's exit killed another's consumer and left a purge queued (the lane orchestrator's
 * `sharedServices.ts` refuses the same way).
 */
describe('the one-emulator path never adopts a service', () => {
    it('refuses a parse worker it did not start, names its pid, and starts nothing', () => {
        const sandbox = makeSandbox();
        writeFileSync(path.join(sandbox.bin, 'pgrep'), '#!/usr/bin/env bash\necho 4242\nexit 0\n');
        chmodSync(path.join(sandbox.bin, 'pgrep'), 0o755);
        writeFileSync(path.join(sandbox.bin, 'npm'), `#!/usr/bin/env bash\necho "npm $*" >> "${sandbox.calls}"\n`);
        chmodSync(path.join(sandbox.bin, 'npm'), 0o755);
        mkdirSync(sandbox.state, { recursive: true });

        const result = run(sandbox, `local_maestro_start_worker '${sandbox.state}'`);

        expect(result.status).not.toBe(0);
        expect(result.stderr).toMatch(/4242/u);
        expect(readFileSync(sandbox.calls, 'utf8')).toBe('');
    });
});

/**
 * ⛔ NO EMULATOR BOOTS ON WSL BY DEFAULT. Nested Android emulators crashed Windows twice (a hypervisor bugcheck, 2026-11-08), so
 * Android lanes run on the Mac and `LOCAL_MAESTRO_ANDROID_ON=wsl` is the explicit opt-in. The one-emulator `flows` mode boots
 * the lane AVD (`LOCAL_MAESTRO_AVD`) on WSL itself, so it asks first.
 */
describe('local_maestro_start_emulator — where an emulator may boot', () => {
    const spawned = (sandbox: Sandbox): boolean => /^emulator /mu.test(readFileSync(sandbox.calls, 'utf8'));

    it('refuses to boot on WSL when LOCAL_MAESTRO_ANDROID_ON is not set, and starts nothing', () => {
        const sandbox = makeSandbox();
        const result = run(sandbox, `local_maestro_start_emulator "${sandbox.state}"`);

        expect(result.status).not.toBe(0);
        expect(result.stderr).toContain('LOCAL_MAESTRO_ANDROID_ON');
        expect(spawned(sandbox)).toBe(false);
    });

    it('refuses when it is set to the Mac, because that host boots its own emulators over ssh', () => {
        const sandbox = makeSandbox();
        const result = run(sandbox, `local_maestro_start_emulator "${sandbox.state}"`, {
            LOCAL_MAESTRO_ANDROID_ON: 'mac',
        });

        expect(result.status).not.toBe(0);
        expect(spawned(sandbox)).toBe(false);
    });

    it('refuses a value that is neither mac nor wsl', () => {
        const result = run(makeSandbox(), 'local_maestro_android_host', { LOCAL_MAESTRO_ANDROID_ON: 'both' });

        expect(result.status).not.toBe(0);
        expect(result.stderr).toContain('LOCAL_MAESTRO_ANDROID_ON');
    });

    it('answers mac by default and wsl when it is asked for', () => {
        expect(run(makeSandbox(), 'local_maestro_android_host').stdout.trim()).toBe('mac');
        expect(
            run(makeSandbox(), 'local_maestro_android_host', { LOCAL_MAESTRO_ANDROID_ON: 'wsl' }).stdout.trim(),
        ).toBe('wsl');
    });
});

/**
 * The one-emulator path builds the lane AVD from the SAME settings the lanes use (ADR-0088 §5), through the same
 * `androidLaneHost.sh ensure-avd`, before it boots: a machine that has never had the AVD gets it from the settings, and one
 * that has gets the settings written over it again. Nothing here boots an emulator.
 */
describe('local_maestro_ensure_avd — the lane AVD comes from the settings', () => {
    /** Fake `avdmanager` that makes the AVD folder the way the real one does, in a temp AVD home. */
    function withAvdTools(sandbox: Sandbox) {
        const avdHome = path.join(path.dirname(sandbox.bin), 'avd');
        mkdirSync(avdHome, { recursive: true });
        writeFileSync(
            path.join(sandbox.bin, 'avdmanager'),
            `#!/usr/bin/env bash\necho "avdmanager $*" >> "${sandbox.calls}"\nname=""; while [ $# -gt 0 ]; do [ "$1" = -n ] && name="$2"; shift; done\n` +
                `mkdir -p "${avdHome}/$name.avd"; printf 'hw.lcd.width=1080\\n' > "${avdHome}/$name.avd/config.ini"\n`,
        );
        chmodSync(path.join(sandbox.bin, 'avdmanager'), 0o755);

        return avdHome;
    }

    it('creates the AVD from the x86_64 image and writes every setting over the defaults', () => {
        const sandbox = makeSandbox();
        const avdHome = withAvdTools(sandbox);
        const result = run(sandbox, 'local_maestro_ensure_avd', { ANDROID_AVD_HOME: avdHome });
        const config = readFileSync(path.join(avdHome, 'ks_lane_lean.avd/config.ini'), 'utf8');

        expect(result.status, result.stderr).toBe(0);
        expect(readFileSync(sandbox.calls, 'utf8')).toContain(
            'avdmanager create avd -n ks_lane_lean -k system-images;android-34;google_apis;x86_64',
        );
        expect(config).toContain('hw.lcd.width=720');
        expect(config).toContain('hw.cpu.ncore=2');
        expect(config).not.toContain('hw.lcd.width=1080');
    });

    it('does not create it twice, and still writes the settings', () => {
        const sandbox = makeSandbox();
        const avdHome = withAvdTools(sandbox);
        run(sandbox, 'local_maestro_ensure_avd', { ANDROID_AVD_HOME: avdHome });
        writeFileSync(path.join(avdHome, 'ks_lane_lean.avd/config.ini'), 'hw.lcd.width=1\n');
        run(sandbox, 'local_maestro_ensure_avd', { ANDROID_AVD_HOME: avdHome });

        expect(readFileSync(sandbox.calls, 'utf8').match(/avdmanager create/gu)).toHaveLength(1);
        expect(readFileSync(path.join(avdHome, 'ks_lane_lean.avd/config.ini'), 'utf8')).toContain('hw.lcd.width=720');
    });

    it('is run before the emulator boots, and a failure stops the boot', () => {
        const sandbox = makeSandbox();
        mkdirSync(sandbox.state, { recursive: true });
        const body =
            'local_maestro_ensure_avd() { echo ENSURE >> "$CALLS"; return "${ENSURE_RC:-0}"; }\n' +
            'sleep() { :; }\n' +
            `local_maestro_start_emulator "${sandbox.state}"`;
        const first = run(sandbox, body, { LOCAL_MAESTRO_ANDROID_ON: 'wsl', CALLS: sandbox.calls });
        const lines = readFileSync(sandbox.calls, 'utf8').split('\n');

        expect(first.status).not.toBe(0);
        expect(lines.indexOf('ENSURE')).toBeGreaterThanOrEqual(0);
        expect(lines.findIndex((line) => line.startsWith('emulator '))).toBeGreaterThan(lines.indexOf('ENSURE'));

        const failing = makeSandbox();
        mkdirSync(failing.state, { recursive: true });
        run(failing, body.replace(`"${sandbox.state}"`, `"${failing.state}"`), {
            LOCAL_MAESTRO_ANDROID_ON: 'wsl',
            CALLS: failing.calls,
            ENSURE_RC: '1',
        });

        expect(readFileSync(failing.calls, 'utf8')).not.toMatch(/^emulator /mu);
    });
});

/**
 * `reset --mode needsReview` writes one verdict row straight into the LOCAL recipe database, so the seed tools need its
 * address. It is never typed here: it is what the running stack provides — the recipe container's own `DB_NAME`,
 * `DB_USERNAME` and `DB_PASSWORD`, and the host port the Postgres container publishes — pointed at loopback. The seed then
 * refuses any URL whose host is not loopback (`requireLocalSeedTarget`), so this is a convenience and not the control.
 */
describe('the recipe database the needsReview seed writes', () => {
    const RECIPE_ENV =
        'DB_NAME=kitchensink_recipes_local\nDB_USERNAME=postgres\nDB_PASSWORD=postgres\nNODE_ENV=development\n';

    function withDocker(sandbox: Sandbox, recipeEnv: string): void {
        writeFileSync(
            path.join(sandbox.bin, 'docker'),
            [
                '#!/usr/bin/env bash',
                `echo "docker $*" >> "${sandbox.calls}"`,
                'case "$*" in',
                `    *"inspect"*"local-sandbox-recipes"*) printf '%s' '${recipeEnv}' ;;`,
                '    *) exit 1 ;;',
                'esac',
                '',
            ].join('\n'),
        );
        chmodSync(path.join(sandbox.bin, 'docker'), 0o755);
    }

    const echoUrl = (sandbox: Sandbox, env: Readonly<Record<string, string>> = {}): string =>
        run(sandbox, `local_maestro_seed_env '${sandbox.state}'; echo "[\${E2E_SEED_RECIPE_DATABASE_URL-unset}]"`, env)
            .stdout.trim()
            .split('\n')
            .at(-1) ?? '';

    it('is the running stack’s own database, on loopback, with the published port', () => {
        const sandbox = makeSandbox();
        withDocker(sandbox, RECIPE_ENV);

        expect(echoUrl(sandbox, { LOCAL_MAESTRO_POSTGRES_PORT: '5433' })).toBe(
            '[postgres://postgres:postgres@127.0.0.1:5433/kitchensink_recipes_local]',
        );
    });

    it('⛔ is left UNSET, never guessed, when the stack is not running — the seed then refuses by name', () => {
        const sandbox = makeSandbox();
        writeFileSync(path.join(sandbox.bin, 'docker'), '#!/usr/bin/env bash\nexit 1\n');
        chmodSync(path.join(sandbox.bin, 'docker'), 0o755);

        expect(echoUrl(sandbox)).toBe('[unset]');
    });

    it('⛔ is left unset for a password a URL would have to escape, rather than building a URL that means something else', () => {
        const sandbox = makeSandbox();
        withDocker(sandbox, 'DB_NAME=r\nDB_USERNAME=u\nDB_PASSWORD=p@ss/word\n');

        expect(echoUrl(sandbox)).toBe('[unset]');
    });

    it('does not break the other seed variables when it cannot be built', () => {
        const sandbox = makeSandbox();
        writeFileSync(path.join(sandbox.bin, 'docker'), '#!/usr/bin/env bash\nexit 1\n');
        chmodSync(path.join(sandbox.bin, 'docker'), 0o755);

        const result = run(sandbox, `local_maestro_seed_env '${sandbox.state}'; echo "$E2E_SEED_FOOD_URL"`);

        expect(result.status).toBe(0);
        expect(result.stdout.trim().split('\n').at(-1)).toBe('http://localhost:3002');
    });
});

/**
 * ADDED 2026-11-19 (LS-PORT, staff review): no function of the door states a default stack. A fact that
 * `local_maestro_stack_env` should have exported is a refusal that names the variable, never the default stack's value,
 * because a silent default aims a run at another session's stack.
 */
describe('the door falls back to no default stack', () => {
    const SEED_URLS = ['E2E_SEED_RECIPE_URL', 'E2E_SEED_IDENTITY_URL', 'E2E_SEED_FOOD_URL'] as const;
    const stackUrls: Record<string, string> = {
        E2E_SEED_RECIPE_URL: 'http://localhost:3110',
        E2E_SEED_IDENTITY_URL: 'http://localhost:3111',
        E2E_SEED_FOOD_URL: 'http://localhost:3112',
    };

    it('pins AWS to the stack LocalStack only when the stack states it', () => {
        const refused = run(makeSandbox(), 'local_maestro_pin_aws', { LOCAL_MAESTRO_LOCALSTACK: '' });

        expect(refused.status).toBe(1);
        expect(refused.stderr).toContain('local:maestro: LOCAL_MAESTRO_LOCALSTACK is not set');

        const pinned = run(makeSandbox(), 'local_maestro_pin_aws; echo "$AWS_ENDPOINT_URL"', {
            LOCAL_MAESTRO_LOCALSTACK: 'http://localhost:4666',
        });

        expect(pinned.stdout.trim()).toBe('http://localhost:4666');
    });

    it.each(SEED_URLS)('the seed refuses when %s is not set, and names it', (missing) => {
        const env = { ...stackUrls, [missing]: '' };
        const sandbox = makeSandbox();
        const result = run(sandbox, `local_maestro_seed_env '${sandbox.state}'`, env);

        expect(result.status).toBe(1);
        expect(result.stderr).toContain(`local:maestro: ${missing} is not set`);
    });

    it('the recipe database address is not read from the default stack when the container names are unset', () => {
        const sandbox = makeSandbox();
        writeFileSync(
            path.join(sandbox.bin, 'docker'),
            `#!/usr/bin/env bash\necho "docker $*" >> "${sandbox.calls}"\n`,
        );
        chmodSync(path.join(sandbox.bin, 'docker'), 0o755);
        const result = run(sandbox, 'local_maestro_recipe_database_url', {
            LOCAL_MAESTRO_RECIPES_CONTAINER: '',
        });

        expect(result.status).toBe(1);
        expect(result.stderr).toContain('local:maestro: LOCAL_MAESTRO_RECIPES_CONTAINER is not set');
        expect(readFileSync(sandbox.calls, 'utf8')).not.toContain('docker');
    });

    it('the recipe database address uses the Postgres port the stack stated, and asks Docker for no port', () => {
        const sandbox = makeSandbox();
        writeFileSync(
            path.join(sandbox.bin, 'docker'),
            [
                '#!/usr/bin/env bash',
                `echo "docker $*" >> "${sandbox.calls}"`,
                'if [ "$1" = port ]; then exit 1; fi',
                'printf "DB_NAME=recipes\\nDB_USERNAME=u\\nDB_PASSWORD=p\\n"',
                '',
            ].join('\n'),
        );
        chmodSync(path.join(sandbox.bin, 'docker'), 0o755);
        const stated = {
            LOCAL_MAESTRO_RECIPES_CONTAINER: 'local-sandbox-3100-recipes',
        };

        const found = run(sandbox, 'local_maestro_recipe_database_url', {
            ...stated,
            LOCAL_MAESTRO_POSTGRES_PORT: '5532',
        });

        expect(found.status).toBe(0);
        expect(found.stdout.trim()).toBe('postgres://u:p@127.0.0.1:5532/recipes');
        expect(readFileSync(sandbox.calls, 'utf8')).not.toContain('docker port');

        const refused = run(sandbox, 'local_maestro_recipe_database_url', {
            ...stated,
            LOCAL_MAESTRO_POSTGRES_PORT: '',
        });

        expect(refused.status).toBe(1);
        expect(refused.stderr).toContain('local:maestro: LOCAL_MAESTRO_POSTGRES_PORT is not set');
    });

    it('the parse worker is not started on the default stack when the stack states no overrides', () => {
        const sandbox = makeSandbox();
        writeFileSync(path.join(sandbox.bin, 'npm'), `#!/usr/bin/env bash\necho "npm $*" >> "${sandbox.calls}"\n`);
        chmodSync(path.join(sandbox.bin, 'npm'), 0o755);
        const result = run(sandbox, `local_maestro_start_worker '${sandbox.state}'`, {
            LOCAL_MAESTRO_WORKER_PATTERN: 'no-such-worker-command-line',
        });

        expect(result.status).toBe(1);
        expect(result.stderr).toContain('local:maestro: LOCAL_MAESTRO_WORKER_SQS_ENDPOINT is not set');
        expect(readFileSync(sandbox.calls, 'utf8')).not.toContain('npm');
    });

    it('keeps the worker pattern the caller states, so a process matching the default is no worker', () => {
        // The decoy's command line matches the DEFAULT pattern, so on any machine the default pattern would refuse it.
        const decoyTag = 'src/local/main.ts';
        const decoy = spawn(process.execPath, ['-e', 'setTimeout(() => undefined, 30000)', decoyTag], {
            stdio: 'ignore',
        });

        try {
            // The decoy must be visible to pgrep before the script looks, or the test would pass by being early.
            for (
                let tries = 0;
                tries < 50 && spawnSync('pgrep', ['-f', `setTimeout.*${decoyTag}`]).status !== 0;
                tries += 1
            ) {
                spawnSync('sleep', ['0.1']);
            }

            // Not seen after the wait: the test cannot prove anything, so it must not pass by looking at nothing.
            expect(spawnSync('pgrep', ['-f', `setTimeout.*${decoyTag}`]).status).toBe(0);

            const sandbox = makeSandbox();
            const result = run(sandbox, `local_maestro_start_worker '${sandbox.state}'`, {
                LOCAL_MAESTRO_WORKER_PATTERN: 'no-such-worker-command-line',
            });

            expect(result.stderr).not.toContain('a parse worker this run did not start is running');
            expect(result.stderr).toContain('local:maestro: LOCAL_MAESTRO_WORKER_SQS_ENDPOINT is not set');
        } finally {
            decoy.kill();
        }
    });
});
