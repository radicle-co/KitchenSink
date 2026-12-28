import { mkdirSync, mkdtempSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { APP_ENTRY } from '@kitchensink/e2e-plan/bundleCandidate';
import type { PlanJson } from '@kitchensink/e2e-plan/runPlan';
import { describe, expect, it, vi } from 'vitest';

import { bundleSources, runInGroup, withSourceRule } from '../sourceRule.js';

const APP = APP_ENTRY;
const ORPHAN = 'packages/apps/commise/mobile/src/orphan.ts';
/** A file of the same package that ships, which shows the bundle lists that package by its repo path. */
const SIBLING = 'packages/apps/commise/mobile/src/shipped.ts';

describe('bundleSources', () => {
    it('exports through the test app`s own script, and lists the sources as repo paths', async () => {
        const calls: (readonly string[])[] = [];
        const sources = await bundleSources('ios', { A: 'b' }, '/repo', undefined, (command, args, options) => {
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

    it('hands the export its abort signal', async () => {
        const { signal } = new AbortController();
        const run = vi.fn((_command: string, _args: readonly string[], _options: { signal?: AbortSignal }) =>
            Promise.resolve(),
        );

        await bundleSources('android', {}, '/repo', signal, run);

        // mutant: the signal dropped, so a stopped run waits for the export
        expect(run.mock.calls[0]?.[2].signal).toBe(signal);
    });

    it('removes its folder when the export fails', async () => {
        let out = '';
        const run = vi.fn((_command: string, args: readonly string[]) => {
            out = args.at(-1) ?? '';

            return Promise.reject(new Error('export failed'));
        });

        await expect(bundleSources('android', {}, '/repo', undefined, run)).rejects.toThrow('export failed');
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

    it('kills the group when its signal aborts, and says what a failed command printed', async () => {
        const abort = new AbortController();
        const run = runInGroup('sleep', ['30'], { signal: abort.signal });

        abort.abort();
        await expect(run).rejects.toThrow(/exit/u);
        await expect(runInGroup('sh', ['-c', 'echo broken >&2; exit 1'], {})).rejects.toThrow(/exit 1: broken/u);
    });

    it('resolves a command that succeeds, and rejects one that cannot start', async () => {
        await expect(runInGroup('true', [], {})).resolves.toBeUndefined();
        await expect(runInGroup('/no/such/command', [], {})).rejects.toThrow(/ENOENT/u);
    });

    it('rejects a command that fails', async () => {
        await expect(runInGroup('false', [], {})).rejects.toThrow(/exit/u);
    });

    it('kills a command that ignores SIGTERM', async () => {
        const run = runInGroup('sh', ['-c', "trap '' TERM; sleep 30"], { timeoutMs: 100 });

        await expect(run).rejects.toThrow(/timed out/u);
    }, 5_000);

    it('kills at once a command whose signal aborted before it started', async () => {
        const run = runInGroup('sleep', ['30'], { signal: AbortSignal.abort() });

        await expect(run).rejects.toThrow(/exit/u);
    }, 5_000);

    it('signals nothing once its command has ended, whether its time runs out or its signal aborts', async () => {
        const abort = new AbortController();
        const kill = vi.spyOn(process, 'kill');

        try {
            await runInGroup('true', [], { timeoutMs: 2_000, signal: abort.signal });
            abort.abort();
            await new Promise((resolve) => setTimeout(resolve, 2_200));

            // mutants: the timer left running, or the abort listener left on, signals a group that may be another's
            expect(kill).not.toHaveBeenCalled();
        } finally {
            kill.mockRestore();
        }
    });

    it('keeps only the end of a long error output, and trims a short one', async () => {
        const long = runInGroup('sh', ['-c', "head -c 2100 /dev/zero | tr '\\0' x >&2; printf END >&2; exit 1"], {});

        await expect(long).rejects.toHaveProperty('message', `sh exit 1: ${'x'.repeat(1997)}END`);
        await expect(runInGroup('sh', ['-c', 'echo broken >&2; exit 1'], {})).rejects.toHaveProperty(
            'message',
            'sh exit 1: broken',
        );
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
        expect(result.unbundled).toBeUndefined();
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

    it('says which files the bundle does not clear', async () => {
        const said = vi.fn();

        await withSourceRule(plan, () => Promise.resolve([APP, ORPHAN]), said);

        expect(said).toHaveBeenCalledWith(`the app bundle does not clear ${ORPHAN}, so every flow runs`);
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
