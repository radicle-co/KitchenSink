import { appendFileSync, chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { appendJsonLine, assertPrivateFolder, readJsonLines } from '../privateFolder.js';
import { makeFolder } from './testFolder.js';

describe('the lines of a file', () => {
    const row = z.strictObject({ n: z.number() });

    it('closes a half line before the next one, and names it by its number only', () => {
        const path = join(makeFolder(), 'lines.jsonl');

        appendJsonLine(path, { n: 1 });
        appendFileSync(path, '{"n":');
        appendJsonLine(path, { n: 3 });

        expect(readJsonLines(path, row)).toEqual({ rows: [{ n: 1 }, { n: 3 }], unread: [2] });
        expect(readFileSync(path, 'utf8').endsWith('\n')).toBe(true);
    });

    it('reads no file as an empty one', () => {
        expect(readJsonLines(join(makeFolder(), 'none.jsonl'), row)).toEqual({ rows: [], unread: [] });
    });
});

describe('assertPrivateFolder', () => {
    it.each(['directory', 'file'])('refuses a folder inside a git work tree whose .git is a %s', (kind) => {
        const root = makeFolder();
        const inside = join(root, 'deep', 'set');

        mkdirSync(inside, { recursive: true, mode: 0o700 });

        if (kind === 'directory') {
            mkdirSync(join(root, '.git'));
        } else {
            writeFileSync(join(root, '.git'), 'gitdir: elsewhere\n');
        }

        expect(() => assertPrivateFolder(inside)).toThrow(/git/);
    });

    it.each([0o750, 0o770])('refuses a folder of mode %s, which its group can read', (mode) => {
        const folder = makeFolder();

        chmodSync(folder, mode);

        expect(() => assertPrivateFolder(folder)).toThrow(/700/);
    });

    it('refuses a folder that others can read, and takes a private one', () => {
        const root = makeFolder();
        const open = join(root, 'open');

        mkdirSync(open, { mode: 0o755 });

        expect(() => assertPrivateFolder(open)).toThrow(/700/);
        expect(assertPrivateFolder(root)).toContain('bakeoff-');
    });
});
