/**
 * `baselineHistory` fails closed: a clone with no `origin/main` has no reference for the baseline, so it throws with
 * the command to fetch instead of passing on nothing.
 */
import { rmSync } from 'node:fs';

import { afterAll, describe, expect, it, vi } from 'vitest';

const repo = vi.hoisted(() => ({ dir: '' }));

vi.mock('./serviceSources.js', async () => {
    const { mkdtempSync: make } = await import('node:fs');
    const { tmpdir: tmp } = await import('node:os');
    const { join } = await import('node:path');
    const { execFileSync: run } = await import('node:child_process');

    repo.dir = make(join(tmp(), 'ratchetHistory-'));
    run('git', ['init', '-q'], {
        cwd: repo.dir,
        env: { ...process.env, GIT_DIR: undefined, GIT_WORK_TREE: undefined },
    });

    return { repoRoot: repo.dir };
});

import { baselineHistory } from './ratchetBaseline.js';

afterAll(() => {
    rmSync(repo.dir, { recursive: true, force: true });
});

describe('baselineHistory', () => {
    it('throws with the fetch command when the clone has no origin/main', () => {
        expect(() => baselineHistory('baseline.json')).toThrow('git fetch origin main');
    });
});
