/**
 * The `sheetBounds` bin (003A U12-C1) run as a process on the real dump fixtures: its exit code is the contract an
 * operator reads (0 clear, 1 a bound fails, 2 bad usage), and `--baseline` is the only way a lifted footer is seen.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it } from 'vitest';

import type { DumpNode } from '../../src/maestroLanes/sheetBounds.js';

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

    it('exits 1 when any one of several dumps fails, and prints one line per dump', () => {
        const run = runBin(['--platform', 'ios', fixturePath('iosRefused'), fixturePath('iosKeyboardUp')]);

        expect(run.status).toBe(1);
        expect(run.stdout.trim().split('\n')).toHaveLength(2);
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
        const isKeyboardNode = (node: DumpNode): boolean =>
            /inputmethod|^UIKeyboard|^inputView$/.test(node.attributes?.['resource-id'] ?? '');
        const withoutKeyboardNodes = (node: DumpNode): DumpNode => ({
            ...node,
            children: (node.children ?? []).filter((child) => !isKeyboardNode(child)).map(withoutKeyboardNodes),
        });
        const lifted = path.join(scratch, 'iosLifted.json');

        writeFileSync(
            lifted,
            JSON.stringify(withoutKeyboardNodes(JSON.parse(readFileSync(fixturePath('iosKeyboardUp'), 'utf8')))),
        );

        const without = runBin(['--platform', 'ios', lifted]);
        const withBaseline = runBin(['--platform', 'ios', '--baseline', fixturePath('iosBaseline'), lifted]);

        expect(without.stdout).toContain('keyboard=absent');
        expect(withBaseline.stdout).toContain('keyboard=present:footer-lifted');
        expect(withBaseline.stdout).toContain('a keyboard is up (present:footer-lifted)');
    });
});
