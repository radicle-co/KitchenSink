/** An invented set in a private folder of its own. */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { sha256Hex } from '../digest.js';
import { makeFolder } from './testFolder.js';

export const MARKER = 'zebramarker';

export function makeRecipe(id: string, over: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        id,
        sourceKind: 'written',
        language: 'en',
        title: `${MARKER} soup`,
        ingredients: [`2 cups ${MARKER} water`],
        steps: [`Boil the ${MARKER} water.`],
        tags: [],
        block: 'audit',
        source: 'invented',
        sourceTitle: 'invented',
        ...over,
    };
}

export const SMALL_CUT = {
    choosing: ['e001'],
    judging: ['e002'],
    planting: ['e003'],
    reserve: ['e004'],
    held: ['e005'],
};

export interface SetFiles {
    readonly recipes?: readonly unknown[];
    readonly written?: readonly unknown[];
    /** Laid over the small cut and the true digest of the set. */
    readonly cut?: Record<string, unknown>;
}

const lines = (rows: readonly unknown[]): string =>
    rows.map((row) => (typeof row === 'string' ? row : JSON.stringify(row))).join('\n') + '\n';

export function makeSetFolder(files: SetFiles = {}): string {
    const folder = makeFolder();
    const recipes = lines(files.recipes ?? ['e001', 'e002', 'e003', 'e004', 'e005'].map((id) => makeRecipe(id)));

    writeFileSync(join(folder, 'recipes.jsonl'), recipes);
    writeFileSync(join(folder, 'written.jsonl'), lines(files.written ?? [makeRecipe('w001')]));
    writeFileSync(
        join(folder, 'cut.json'),
        JSON.stringify({ setDigest: sha256Hex(recipes), ...SMALL_CUT, ...files.cut }, null, 4),
    );

    return folder;
}
