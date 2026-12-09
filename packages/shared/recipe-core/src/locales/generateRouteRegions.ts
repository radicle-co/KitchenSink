/**
 * Write `routeRegions.generated.ts`. Run it with `npm run generate:route-regions` after `i18n-iso-countries` or
 * `cldr-core` changes, then format the file.
 *
 * @sideEffect Writes the generated module beside this script.
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { renderRouteRegionsModule } from './routeRegionsSource.js';

writeFileSync(join(dirname(fileURLToPath(import.meta.url)), 'routeRegions.generated.ts'), renderRouteRegionsModule());
