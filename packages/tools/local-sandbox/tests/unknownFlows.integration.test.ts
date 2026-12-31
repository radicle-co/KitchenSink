import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

const BIN = fileURLToPath(new URL('../bin/maestroLanes.ts', import.meta.url));
const dirs: string[] = [];

afterEach(() => {
    for (const dir of dirs.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

/**
 * Runs the real bin with a stub `gh` that answers "no pull request" and a stub `git`, so the ready gate refuses every
 * time (`noPullRequest`). `XDG_STATE_HOME` is a temp folder, so a run that starts anything leaves a folder in it.
 *
 * @sideEffect Spawns `tsx` and writes under the OS temp directory.
 */
function runBin(platform: 'android' | 'ios', ...flags: readonly string[]) {
    const root = mkdtempSync(path.join(tmpdir(), 'unknownFlows-'));
    const bin = path.join(root, 'bin');
    const state = path.join(root, 'state');

    dirs.push(root);
    mkdirSync(bin);
    writeFileSync(path.join(bin, 'gh'), '#!/usr/bin/env bash\necho "no pull requests found for branch" >&2\nexit 1\n');
    writeFileSync(
        path.join(bin, 'git'),
        [
            '#!/usr/bin/env bash',
            'case "$*" in',
            `  "rev-parse HEAD") echo ${'a'.repeat(40)} ;;`,
            '  "status --porcelain") ;;',
            '  "symbolic-ref --quiet HEAD") echo refs/heads/branch ;;',
            '  *) ;;',
            'esac',
            'exit 0',
            '',
        ].join('\n'),
    );
    chmodSync(path.join(bin, 'gh'), 0o755);
    chmodSync(path.join(bin, 'git'), 0o755);

    const result = spawnSync(process.execPath, ['--import', 'tsx', BIN, '--platform', platform, ...flags], {
        encoding: 'utf8',
        env: {
            ...process.env,
            PATH: `${bin}:${process.env['PATH'] ?? ''}`,
            XDG_STATE_HOME: state,
            GITHUB_ACTIONS: '',
            TURBO_SCM_BASE: '',
        },
    });

    return { ...result, state };
}

describe('maestro:lanes --flows with an id the runner does not know (#662)', () => {
    it.each(['ios', 'android'] as const)(
        "on %s, exits 2 with the guard's line before the gate and starts nothing",
        (platform) => {
            const run = runBin(
                platform,
                '--flows',
                'recipes/pasteListSettle',
                'sourceStatementPaidSite',
                'zzzNoSuchFlow',
            );

            expect(run.status).toBe(2);
            expect(run.stderr).toContain('no such flow: sourceStatementPaidSite, zzzNoSuchFlow. ');
            expect(run.stderr).toContain('full flow id');
            expect(run.stderr).not.toContain('refused (');
            expect(
                existsSync(path.join(run.state, 'kitchensink')) ? readdirSync(path.join(run.state, 'kitchensink')) : [],
            ).toEqual([]);
        },
    );
});

describe('maestro:lanes --flows with only known ids goes past the guard, to the gate (#662)', () => {
    it('is not refused as an unknown flow: the ready gate refuses it for having no pull request', () => {
        const run = runBin('ios', '--flows', 'recipes/pasteListSettle');

        expect(run.status).toBe(2);
        expect(run.stderr).not.toContain('no such flow');
        expect(run.stderr).toContain('refused (noPullRequest)');
    });
});
