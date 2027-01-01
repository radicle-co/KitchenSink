/**
 * The ingredient names of the set, as the parser reads them, into one file that a person then reads and repairs. A
 * line without a name stays unreadable until that person marks it: nothing is guessed.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { parseIngredientLine } from '@kitchensink/recipe-import-core';

import { loadSet, recipesFor, type SetPart } from './evaluationSet.js';
import { assertPrivateFolder } from './privateFolder.js';
import { BakeOffRefusal } from './refusal.js';

const NAMES_FILE = 'names.jsonl';
/** Every part but the held recipes, which nobody may read. */
const PARTS: readonly SetPart[] = ['choosing', 'judging', 'planting', 'reserve', 'written'];

/**
 * @throws {BakeOffRefusal} When the file is there: it may hold repairs made by hand.
 * @sideEffect Reads and writes the folder.
 */
export function prepareNames(given: string, print: (line: string) => void): void {
    const folder = assertPrivateFolder(given);
    const set = loadSet(folder);
    const unnamed: string[] = [];
    const recipes = PARTS.flatMap((part) => recipesFor(set, part)).map(({ id, ingredients }) => {
        const lines = ingredients.map((line) => ({ line, name: parseIngredientLine(line).name || null }));

        if (lines.some(({ name }) => name === null)) {
            unnamed.push(id);
        }

        return { id, lines };
    });

    try {
        writeFileSync(join(folder, NAMES_FILE), recipes.map((entry) => `${JSON.stringify(entry)}\n`).join(''), {
            flag: 'wx',
            mode: 0o600,
        });
    } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
            throw new BakeOffRefusal(`${NAMES_FILE} is there already: it may hold repairs`);
        }

        throw error;
    }

    print(`${String(recipes.length)} recipes; a line without a name, to be marked: ${unnamed.join(' ') || 'none'}`);
}
