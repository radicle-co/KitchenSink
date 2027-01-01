import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach } from 'vitest';

const made: string[] = [];

afterEach(() => {
    made.splice(0).forEach((folder) => {
        rmSync(folder, { recursive: true, force: true });
    });
});

/** A private folder of its own, outside every git tree, removed after the test. */
export function makeFolder(): string {
    const folder = mkdtempSync(join(tmpdir(), 'bakeoff-'));

    made.push(folder);

    return folder;
}
