/**
 * `baselineHistory` fails closed: a clone with no `origin/main` has no reference for the baseline, so it throws with
 * the command to fetch instead of passing on nothing.
 */
import { rmSync } from 'node:fs';

import { afterAll, describe, expect, it, vi } from 'vitest';

const repo = vi.hoisted(() => ({ dir: '' }));

vi.mock('./serviceSources.js', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const { execFileSync } = await import('node:child_process');

    // The subject's own git calls read the environment too, so a hook's GIT_DIR must not reach them either.
    vi.stubEnv('GIT_DIR', undefined);
    vi.stubEnv('GIT_WORK_TREE', undefined);
    repo.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ratchetHistory-'));
    execFileSync('git', ['init', '-q'], { cwd: repo.dir });

    return { repoRoot: repo.dir };
});

import { baselineHistory } from './ratchetBaseline.js';

afterAll(() => {
    vi.unstubAllEnvs();
    rmSync(repo.dir, { recursive: true, force: true });
});

describe('baselineHistory', () => {
    it('throws with the fetch command when the clone has no origin/main', () => {
        expect(() => baselineHistory('baseline.json')).toThrow('git fetch origin main');
    });
});
