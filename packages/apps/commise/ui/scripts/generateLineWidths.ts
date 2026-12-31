/**
 * Write `src/lineFit/lineWidths.generated.ts`. Run it with `npm run generate:line-widths` after the Inter font package
 * changes.
 *
 * @sideEffect Writes the generated module.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { renderLineWidthsModule } from '../src/lineFit/lineWidthsSource.js';

writeFileSync(
    fileURLToPath(new URL('../src/lineFit/lineWidths.generated.ts', import.meta.url)),
    renderLineWidthsModule(),
);
