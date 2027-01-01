/**
 * The ingredient names of the set, as the parser reads them, into one file that a person then reads and repairs. A
 * line without a name stays unreadable until that person marks it: nothing is guessed.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { parseIngredientLine } from '@kitchensink/recipe-import-core';

import { loadKeptSet } from './asked.js';
import { NAMES_FILE, recipesFor, SET_PARTS } from './evaluationSet.js';
import { assertPrivateFolder, jsonLinesOf } from './privateFolder.js';
import { BakeOffRefusal } from './refusal.js';

/**
 * @throws {BakeOffRefusal} When the file is there: it may hold repairs made by hand.
 * @sideEffect Reads and writes the folder.
 */
export function prepareNames(given: string, print: (line: string) => void): void {
    const folder = assertPrivateFolder(given);
    const { set } = loadKeptSet(folder);
    const unnamed: string[] = [];
    const recipes = SET_PARTS.flatMap((part) => recipesFor(set, part)).map(({ id, ingredients }) => {
        const lines = ingredients.map((line) => ({ line, name: parseIngredientLine(line).name || null }));

        if (lines.some(({ name }) => name === null)) {
            unnamed.push(id);
        }

        return { id, lines };
    });

    try {
        writeFileSync(join(folder, NAMES_FILE), jsonLinesOf(recipes), {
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
