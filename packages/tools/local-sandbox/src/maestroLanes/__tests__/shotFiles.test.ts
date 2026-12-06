import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { createLocalShotLister, createMacShotLister } from '../shotFiles.js';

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

describe('the local shot lister', () => {
    it('lists only the PNGs whose file time falls inside the window, never one from before it', async () => {
        const dir = mkdtempSync(path.join(tmpdir(), 'shots-'));
        dirs.push(dir);
        shot(dir, 'old.png', 1_000);
        shot(dir, 'inside.png', 5_000);
        shot(dir, 'after.png', 9_000);
        shot(dir, 'notes.txt', 5_000);

        await expect(createLocalShotLister([dir]).between(2_000, 6_000)).resolves.toEqual([
            path.join(dir, 'inside.png'),
        ]);
    });

    it('reads a folder that does not exist as empty', async () => {
        await expect(createLocalShotLister(['/no/such/folder']).between(0, 10)).resolves.toEqual([]);
    });
});

describe('the local shot lister, nested folders', () => {
    it('finds a shot a flow wrote into a subfolder', async () => {
        const dir = mkdtempSync(path.join(tmpdir(), 'shots-'));
        dirs.push(dir);
        mkdirSync(path.join(dir, 'baselines'));
        shot(path.join(dir, 'baselines'), 'deep.png', 5_000);

        await expect(createLocalShotLister([dir]).between(2_000, 6_000)).resolves.toEqual([
            path.join(dir, 'baselines', 'deep.png'),
        ]);
    });
});

describe('the Mac shot lister', () => {
    it('reads the Mac clock and lists the PNGs in the tree folder whose Mac file time is in the window', async () => {
        const commands: string[] = [];
        const lister = createMacShotLister({
            ssh: (command) => {
                commands.push(command);

                return Promise.resolve(
                    command.startsWith('date')
                        ? '1700000005\n'
                        : '1700000001 /tree/mobile/old.png\n1700000004 /tree/mobile/inside.png\n1700000009 /tree/mobile/after.png\n',
                );
            },
            folder: () => '/tree/mobile',
        });

        await expect(lister.nowMs()).resolves.toBe(1_700_000_005_000);
        await expect(lister.between(1_700_000_003_000, 1_700_000_006_000)).resolves.toEqual([
            '/tree/mobile/inside.png',
        ]);
        expect(commands[0]).toBe('date +%s');
        expect(commands[1]).toBe("find /tree/mobile -name \\*.png -exec stat -f '%m %N' {} +");
    });

    it('lists nothing from output it cannot read', async () => {
        const lister = createMacShotLister({ ssh: () => Promise.resolve('garbage\n\n'), folder: () => '/t' });

        await expect(lister.between(0, 10)).resolves.toEqual([]);
    });
});
