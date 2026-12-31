/**
 * Write `intlLocaleData.generated.ts`. Run it with `npm run generate:intl-locale-data` after `FORMAT_TAGS` changes.
 *
 * @sideEffect Writes the generated module beside this script.
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { FORMAT_TAGS } from '@kitchensink/recipe-core/locales/route-locales';

import { renderIntlLocaleDataModule } from './intlLocaleDataSource';

writeFileSync(
    join(dirname(fileURLToPath(import.meta.url)), 'intlLocaleData.generated.ts'),
    renderIntlLocaleDataModule(FORMAT_TAGS),
);
