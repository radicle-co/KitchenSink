/**
 * The `sheetBounds` bin (003A U12-C1) run as a process on the real dump fixtures: its exit code is the contract an
 * operator reads (0 clear, 1 a bound fails, 2 bad usage), and `--baseline` is the only way a lifted footer is seen.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it } from 'vitest';

const PACKAGE_DIR = fileURLToPath(new URL('../..', import.meta.url));
const FIXTURES = path.join(PACKAGE_DIR, 'src/maestroLanes/__fixtures__/sheetBounds');
const fixturePath = (name: string): string => path.join(FIXTURES, `${name}.json`);
const scratch = mkdtempSync(path.join(tmpdir(), 'sheetBoundsBin-'));

afterAll(() => {
    rmSync(scratch, { recursive: true, force: true });
});

/** @sideEffect Spawns the bin in a child process. */
function runBin(args: readonly string[]): { status: number | null; stdout: string; stderr: string } {
    const result = spawnSync(process.execPath, ['--import', 'tsx', 'bin/sheetBounds.ts', ...args], {
        cwd: PACKAGE_DIR,
        encoding: 'utf8',
    });

    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe('bin/sheetBounds', () => {
    it('exits 0 and prints BOUNDS OK for a clear dump', () => {
        const run = runBin(['--platform', 'ios', fixturePath('iosRefused')]);

        expect(run.status).toBe(0);
        expect(run.stdout).toMatch(/^BOUNDS OK platform=ios /);
    });

    it('exits 1 and prints BOUNDS FAIL when a bound fails', () => {
        const run = runBin(['--platform', 'ios', fixturePath('iosKeyboardUp')]);

        expect(run.status).toBe(1);
        expect(run.stdout).toMatch(/^BOUNDS FAIL platform=ios /);
    });

    it('exits 1 when an earlier dump fails and a later one is clear, and prints one line per dump', () => {
        const run = runBin(['--platform', 'ios', fixturePath('iosKeyboardUp'), fixturePath('iosRefused')]);

        expect(run.status).toBe(1);
        expect(run.stdout.trim().split('\n')).toHaveLength(2);
    });

    it('prints one line per dump, in the order given, each ending with the file it read', () => {
        const clear = fixturePath('iosRefused');
        const failing = fixturePath('iosKeyboardUp');
        const run = runBin(['--platform', 'ios', clear, failing]);
        const [first = '', second = ''] = run.stdout.trim().split('\n');

        expect(run.status).toBe(1);
        expect(first).toMatch(/^BOUNDS OK /);
        expect(first.endsWith(`file=${clear}`)).toBe(true);
        expect(second).toMatch(/^BOUNDS FAIL /);
        expect(second.endsWith(`file=${failing}`)).toBe(true);
    });

    it('exits 2 with the usage text when --platform is missing', () => {
        const run = runBin([fixturePath('iosRefused')]);

        expect(run.status).toBe(2);
        expect(run.stderr).toContain('usage: sheetBounds');
    });

    it('exits 2 with the usage text when no dump is named, and when a flag is unknown', () => {
        expect(runBin(['--platform', 'ios']).status).toBe(2);
        expect(runBin(['--platform', 'ios', '--nope', fixturePath('iosRefused')]).status).toBe(2);
    });

    it('sees a lifted footer only when --baseline names the keyboard-down dump', () => {
        const dumpWithFooterBottom = (footerBottom: number): string =>
            JSON.stringify({
                attributes: { bounds: '[0,0][400,1000]' },
                children: [
                    {
                        attributes: {
                            'resource-id': 'ingredientSheetFooter',
                            bounds: `[0,${String(footerBottom - 100)}][400,${String(footerBottom)}]`,
                        },
                    },
                ],
            });
        const baseline = path.join(scratch, 'baseline.json');
        const lifted = path.join(scratch, 'lifted.json');

        writeFileSync(baseline, dumpWithFooterBottom(900));
        writeFileSync(lifted, dumpWithFooterBottom(750));

        const without = runBin(['--platform', 'ios', lifted]);
        const withBaseline = runBin(['--platform', 'ios', '--baseline', baseline, lifted]);

        expect(without.stdout).toContain('keyboard=absent');
        expect(withBaseline.stdout).toContain('keyboard=present:footer-lifted');
        expect(withBaseline.stdout).toContain('a keyboard is up (present:footer-lifted)');
    });
});
