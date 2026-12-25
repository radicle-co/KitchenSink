import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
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

/** Runs the real bin; `XDG_STATE_HOME` is a temp folder, so a refusal that starts anything leaves a folder in it. */
function runBin(...flags: readonly string[]) {
    const state = mkdtempSync(path.join(tmpdir(), 'unknownFlows-'));
    dirs.push(state);
    const result = spawnSync(process.execPath, ['--import', 'tsx', BIN, '--platform', 'ios', ...flags], {
        encoding: 'utf8',
        env: { ...process.env, XDG_STATE_HOME: state },
    });

    return { ...result, state };
}

describe('maestro:lanes --flows with an id the runner does not know (#662)', () => {
    it('exits 2, names every unknown id and starts nothing, even beside a known one', () => {
        const run = runBin('--flows', 'recipes/pasteListSettle', 'sourceStatementPaidSite', 'zzzNoSuchFlow');

        expect(run.status).toBe(2);
        expect(run.stderr).toContain('sourceStatementPaidSite, zzzNoSuchFlow');
        expect(run.stderr).not.toContain('recipes/pasteListSettle,');
        expect(run.stderr).toContain('full flow id');
        expect(
            existsSync(path.join(run.state, 'kitchensink')) ? readdirSync(path.join(run.state, 'kitchensink')) : [],
        ).toEqual([]);
    });
});
