/**
 * The `prune` command over real files. Each case runs the CLI in a child process against a folder of its own, removed
 * afterwards.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeBoard } from '../__tests__/__fixtures__/makeBoard.js';

const run = promisify(execFile);
const packageRoot = resolve(fileURLToPath(import.meta.url), '../..');
const tsx = resolve(packageRoot, '../../../node_modules/.bin/tsx');
const bin = resolve(packageRoot, 'bin/pruneBoards.ts');

const DEAD = makeBoard({ css: '.used{a:b}\n.ghost{c:d}\n' });
const PRUNED = makeBoard({ css: '.used{a:b}\n' });
const RESIDUE = makeBoard({ css: '.used:not(.ghost){a:b}\n.ghost{c:d}\n' });

interface Result {
    readonly code: number;
    readonly stdout: string;
    readonly stderr: string;
}

/** Whether a failed `execFile` carries the exit code and both streams. */
function isResult(value: unknown): value is Result {
    return typeof value === 'object' && value !== null && 'code' in value && 'stdout' in value && 'stderr' in value;
}

let folder = '';

beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'boardCss-'));
});

afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
});

/** Runs the command with `args`, with `INIT_CWD` set to `initCwd` as npm sets it. */
async function prune(args: readonly string[], initCwd: string | null = folder): Promise<Result> {
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== 'INIT_CWD'));

    if (initCwd !== null) {
        env['INIT_CWD'] = initCwd;
    }

    try {
        const done = await run(tsx, [bin, ...args], { cwd: folder, env });

        return { code: 0, stdout: done.stdout, stderr: done.stderr };
    } catch (error) {
        if (!isResult(error)) {
            throw error;
        }

        return { code: error.code, stdout: error.stdout, stderr: error.stderr };
    }
}

async function board(name: string, html: string): Promise<string> {
    const path = join(folder, name);

    await writeFile(path, html);

    return path;
}

describe('prune', () => {
    it('writes the pruned board in place and exits 0 when no dead class remains', async () => {
        const path = await board('a.dc.html', DEAD);

        expect(await prune([path])).toEqual({ code: 0, stdout: `${path}: removed 1 selectors\n`, stderr: '' });
        expect(await readFile(path, 'utf8')).toBe(PRUNED);
    });

    it('writes nothing under --check and exits 1 when the board would change', async () => {
        const path = await board('a.dc.html', DEAD);

        expect(await prune(['--check', path])).toEqual({
            code: 1,
            stdout: `${path}: removed 1 selectors\n`,
            stderr: '',
        });
        expect(await readFile(path, 'utf8')).toBe(DEAD);
    });

    it('exits 1 under --check for a board that keeps a dead class, and leaves the file as it was', async () => {
        const path = await board('a.dc.html', RESIDUE);

        expect((await prune(['--check', path])).code).toBe(1);
        expect(await readFile(path, 'utf8')).toBe(RESIDUE);
    });

    it('exits 0 under --check for a board with nothing to remove', async () => {
        const path = await board('a.dc.html', PRUNED);

        expect(await prune(['--check', path])).toEqual({ code: 0, stdout: '', stderr: '' });
    });

    it('does nothing the second time', async () => {
        const path = await board('a.dc.html', DEAD);

        await prune([path]);

        expect(await prune([path])).toEqual({ code: 0, stdout: '', stderr: '' });
        expect(await readFile(path, 'utf8')).toBe(PRUNED);
    });

    it('names the classes it had to keep, exits 1, and still writes the board', async () => {
        const path = await board('a.dc.html', RESIDUE);

        expect(await prune([path])).toEqual({
            code: 1,
            stdout: `${path}: removed 1 selectors\n${path}: 1 dead classes kept: ghost\n`,
            stderr: '',
        });
        expect(await readFile(path, 'utf8')).toBe(makeBoard({ css: '.used:not(.ghost){a:b}\n' }));
    });

    it.each([[[]], [['--nope', 'a.dc.html']], [['missing.dc.html']], [['a.dc.html', 'missing.dc.html']]])(
        'exits 2 for %j and writes nothing',
        async (args) => {
            const path = await board('a.dc.html', DEAD);

            expect((await prune(args)).code).toBe(2);
            expect(await readFile(path, 'utf8')).toBe(DEAD);
        },
    );

    it('resolves a relative path against INIT_CWD, not the working directory', async () => {
        const path = await board('a.dc.html', DEAD);
        const elsewhere = await mkdtemp(join(tmpdir(), 'boardCssElsewhere-'));

        try {
            expect(await prune(['a.dc.html'], folder)).toEqual({
                code: 0,
                stdout: `${path}: removed 1 selectors\n`,
                stderr: '',
            });
            expect((await prune(['a.dc.html'], elsewhere)).code).toBe(2);
        } finally {
            await rm(elsewhere, { recursive: true, force: true });
        }
    });

    it('resolves a relative path against the working folder when npm set no INIT_CWD', async () => {
        const path = await board('a.dc.html', DEAD);
        const result = await prune(['a.dc.html'], null);

        expect(result.code).toBe(0);
        expect(await readFile(path, 'utf8')).toBe(PRUNED);
    });

    it('says how to use the command, and names an unknown flag', async () => {
        await board('a.dc.html', DEAD);

        expect(await prune([])).toEqual({
            code: 2,
            stdout: '',
            stderr: 'usage: prune [--check] <board.dc.html>...\n',
        });
        expect(await prune(['--nope', 'a.dc.html'])).toEqual({
            code: 2,
            stdout: '',
            stderr: 'usage: prune [--check] <board.dc.html>... (unknown: --nope)\n',
        });
    });
});
