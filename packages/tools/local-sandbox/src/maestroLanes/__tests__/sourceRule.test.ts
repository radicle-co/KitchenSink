import { mkdirSync, mkdtempSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { PlanJson } from '@kitchensink/e2e-plan/runPlan';
import { describe, expect, it, vi } from 'vitest';

import { APP_ENTRY, absentFromBundle, bundleSources, runInGroup, withSourceRule } from '../sourceRule.js';

const APP = APP_ENTRY;
const ORPHAN = 'packages/apps/commise/mobile/src/orphan.ts';
/** A file of the same package that ships, which shows the bundle lists that package by its repo path. */
const SIBLING = 'packages/apps/commise/mobile/src/shipped.ts';
const UI = 'packages/apps/commise/ui/src/thing.ts';

describe('absentFromBundle', () => {
    it('is true for a file the bundle does not list', () => {
        expect(absentFromBundle([ORPHAN], [APP, SIBLING])).toBe(true);
    });

    it.each([
        ['one of the files is listed', [ORPHAN, APP], [APP, SIBLING]],
        [
            'the map lists no source of the file`s package by its repo path',
            [ORPHAN],
            [APP, `node_modules/x/${SIBLING}`],
        ],
        ['the map lists nothing', [ORPHAN], []],
        ['the map does not list the app entry, so its paths are not what we read them as', [ORPHAN], ['x/App.tsx']],
        [
            'the file`s package ships built files, which may be stale',
            [UI],
            [APP, 'packages/apps/commise/ui/dist/index.js'],
        ],
    ])('is false when %s', (_case, files, sources) => {
        expect(absentFromBundle(files, sources)).toBe(false);
    });
});

describe('bundleSources', () => {
    it('exports through the test app`s own script, and lists the sources as repo paths', async () => {
        const calls: (readonly string[])[] = [];
        const sources = await bundleSources('ios', { A: 'b' }, '/repo', (command, args, options) => {
            const out = args.at(-1) ?? '';

            calls.push([command, ...args.slice(0, -1), JSON.stringify(options.env)]);
            mkdirSync(join(out, '_expo'), { recursive: true });
            writeFileSync(join(out, '_expo', 'app.js.map'), JSON.stringify({ sources: [`/${APP}`, 'a/b'] }));

            return Promise.resolve();
        });

        expect(sources).toEqual([APP, 'a/b']);
        expect(calls).toEqual([
            ['bash', '/repo/packages/apps/commise/mobile/scripts/buildTestApp.sh', 'export-bundle', 'ios', '{"A":"b"}'],
        ]);
    });

    it('removes its folder when the export fails', async () => {
        let out = '';
        const run = vi.fn((_command: string, args: readonly string[]) => {
            out = args.at(-1) ?? '';

            return Promise.reject(new Error('export failed'));
        });

        await expect(bundleSources('android', {}, '/repo', run)).rejects.toThrow('export failed');
        expect(out).not.toBe('');
        expect(existsSync(out)).toBe(false);
    });
});

describe('runInGroup', () => {
    it('kills the whole process group when the command outlives its time', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'sourceRule-'));
        const late = join(dir, 'late');

        await expect(runInGroup('sh', ['-c', `(sleep 1; touch ${late}) & wait`], { timeoutMs: 100 })).rejects.toThrow(
            /timed out/u,
        );
        await new Promise((resolve) => setTimeout(resolve, 1500));
        // mutant: only the shell is killed, and its child lives on to write the file
        expect(existsSync(late)).toBe(false);
        rmSync(dir, { recursive: true, force: true });
    });

    it('resolves a command that succeeds, and rejects one that cannot start', async () => {
        await expect(runInGroup('true', [], {})).resolves.toBeUndefined();
        await expect(runInGroup('/no/such/command', [], {})).rejects.toThrow(/ENOENT/u);
    });

    it('rejects a command that fails', async () => {
        await expect(runInGroup('false', [], {})).rejects.toThrow(/exit/u);
    });
});

describe('withSourceRule', () => {
    const plan: PlanJson = {
        web: { kind: 'some', ids: [] },
        mobile: { kind: 'all', reasons: ['r'] },
        warnings: [],
        base: { kind: 'none', reason: 'n' },
        treeAtStart: null,
        previous: null,
        skipped: ['docs/a.md'],
        unbundled: { files: [ORPHAN], ids: ['f'] },
    };
    const log = vi.fn();

    it('runs the narrowed set when the bundle holds none of the files, and names them as skipped', async () => {
        const result = await withSourceRule(plan, () => Promise.resolve([APP, SIBLING]), log);

        expect(result.mobile).toEqual({ kind: 'some', ids: ['f'] });
        expect(result.skipped).toEqual(['docs/a.md', ORPHAN]);
    });

    it('names the cleared files in order when the plan skipped nothing else', async () => {
        const unsorted = { ...plan, skipped: undefined, unbundled: { files: ['b/src/x.ts', 'a/src/x.ts'], ids: [] } };
        const sources = [APP, 'a/src/y.ts', 'b/src/y.ts'];

        expect((await withSourceRule(unsorted, () => Promise.resolve(sources), log)).skipped).toEqual([
            'a/src/x.ts',
            'b/src/x.ts',
        ]);
    });

    it('keeps every flow when the bundle holds one of the files', async () => {
        expect((await withSourceRule(plan, () => Promise.resolve([APP, ORPHAN]), log)).mobile.kind).toBe('all');
    });

    it('keeps every flow, and says why, when the bundle cannot be built', async () => {
        const result = await withSourceRule(plan, () => Promise.reject(new Error('no expo')), log);

        expect(result).toBe(plan);
        expect(log).toHaveBeenCalledWith(expect.stringContaining('no expo'));
    });

    it('builds no bundle for a plan that offers nothing', async () => {
        const bundle = vi.fn(() => Promise.resolve([APP, SIBLING]));

        await withSourceRule({ ...plan, unbundled: undefined }, bundle, log);
        expect(bundle).not.toHaveBeenCalled();
    });
});
