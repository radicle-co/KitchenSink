/**
 * Write the generated modules from `confusables.txt`, `IdentifierType.txt`
 * (https://www.unicode.org/Public/17.0.0/security/IdentifierType.txt) and the pinned Unicode package. Run it with
 * `npm run generate:unicode`.
 *
 * @sideEffect Reads the data file and writes the generated modules.
 */
import { readFileSync, writeFileSync } from 'node:fs';

import { renderLookAlikes } from '../src/format1/renderLookAlikes.js';
import { renderStandIns } from '../src/unicode17/renderStandIns.js';
import { renderTables } from '../src/unicode17/renderTables.js';
import { loadUnicodeData } from './loadUnicodeData.js';

const fileOf = (name: string): URL => new URL(`../src/${name}`, import.meta.url);
const data = await loadUnicodeData();

for (const [name, source] of Object.entries(renderTables(data))) {
    writeFileSync(fileOf(`unicode17/${name}`), source);
}

writeFileSync(
    fileOf('format1/lookAlikes.generated.ts'),
    renderLookAlikes(data, readFileSync(fileOf('unicode17/confusables.txt'), 'utf8')),
);

writeFileSync(
    fileOf('unicode17/standIns.generated.ts'),
    renderStandIns(
        data,
        readFileSync(fileOf('unicode17/confusables.txt'), 'utf8'),
        readFileSync(fileOf('unicode17/IdentifierType.txt'), 'utf8'),
    ),
);
