import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { shotsBetween } from '../shotFiles.js';

const dirs: string[] = [];

afterEach(() => {
    for (const dir of dirs.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

function shot(dir: string, name: string, atMs: number): void {
    const file = path.join(dir, name);
    writeFileSync(file, 'x');
    utimesSync(file, atMs / 1000, atMs / 1000);
}

describe('shotsBetween', () => {
    it('lists only the PNGs whose file time falls inside the window, never one from before it', () => {
        const dir = mkdtempSync(path.join(tmpdir(), 'shots-'));
        dirs.push(dir);
        shot(dir, 'old.png', 1_000);
        shot(dir, 'inside.png', 5_000);
        shot(dir, 'after.png', 9_000);
        shot(dir, 'notes.txt', 5_000);

        expect(shotsBetween([dir], 2_000, 6_000)).toEqual([path.join(dir, 'inside.png')]);
    });

    it('reads a folder that does not exist as empty', () => {
        expect(shotsBetween(['/no/such/folder'], 0, 10)).toEqual([]);
    });
});
