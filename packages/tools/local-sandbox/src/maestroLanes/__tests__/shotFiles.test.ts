import { describe, expect, it } from 'vitest';

import { createMacShotLister, notCollectedShots } from '../shotFiles.js';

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
        expect(commands[1]).toBe("find /tree/mobile -name \\*.png -exec /usr/bin/stat -f '%m %N' {} +");
    });

    it('fails closed on output it cannot read (the session records not-collected)', async () => {
        const lister = createMacShotLister({ ssh: () => Promise.resolve('garbage\n'), folder: () => '/t' });

        await expect(lister.between(0, 10)).rejects.toThrow(/not a time and a PNG/u);
    });

    it.each(['', 'Fri Dec  6', 'NaN'])('refuses the Mac clock answering %j', async (answer) => {
        const lister = createMacShotLister({ ssh: () => Promise.resolve(answer), folder: () => '/t' });

        await expect(lister.nowMs()).rejects.toThrow(/not whole seconds/u);
    });

    it('lists nothing for an empty folder, and uses the BSD stat by absolute path', async () => {
        const commands: string[] = [];
        const lister = createMacShotLister({
            ssh: (command) => {
                commands.push(command);

                return Promise.resolve('');
            },
            folder: () => '/t',
        });

        await expect(lister.between(0, 10)).resolves.toEqual([]);
        expect(commands[0]).toContain('/usr/bin/stat -f');
    });

    it('counts a file at second 1000 but not one at second 999 when the window opens at 1_000_000 ms', async () => {
        const lister = createMacShotLister({
            ssh: () => Promise.resolve(['1000 /t/in.png', '999 /t/out.png'].join('\n')),
            folder: () => '/t',
        });

        await expect(lister.between(1_000_000, 1_001_000)).resolves.toEqual(['/t/in.png']);
    });

    it('counts a file whose second ends at the window start, and one that starts at the window end', async () => {
        const lister = createMacShotLister({
            ssh: () => Promise.resolve(['1000 /t/a.png', '1006 /t/b.png', '999 /t/c.png', '1007 /t/d.png'].join('\n')),
            folder: () => '/t',
        });

        // The second 1000 spans 1_000_000 to 1_000_999 ms: a window opening at 1_000_999 still counts it.
        await expect(lister.between(1_000_999, 1_006_000)).resolves.toEqual(['/t/a.png', '/t/b.png']);
    });
});

describe('the not-collected lister', () => {
    it('never answers with an empty list', async () => {
        await expect(notCollectedShots.between(0, 10)).resolves.toBe('not-collected');
    });
});
