/**
 * Write the generated modules in `src/unicode17/` from `confusables.txt` and the pinned Unicode package. Run it with
 * `npm run generate:unicode`.
 *
 * @sideEffect Reads the data file and writes the generated modules beside it.
 */
import { readFileSync, writeFileSync } from 'node:fs';

import { renderTables } from '../src/unicode17/renderTables.js';
import { loadUnicodeData } from './loadUnicodeData.js';

const fileOf = (name: string): URL => new URL(`../src/unicode17/${name}`, import.meta.url);
const rendered = renderTables(await loadUnicodeData(), readFileSync(fileOf('confusables.txt'), 'utf8'));

for (const [name, source] of Object.entries(rendered)) {
    writeFileSync(fileOf(name), source);
}
