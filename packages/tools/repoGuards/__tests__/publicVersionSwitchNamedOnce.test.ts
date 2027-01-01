/**
 * FR-090: the public-version switch is read in one place. The source files of recipe-service that name its setting
 * are listed here, so a second read in that service cannot appear unseen. Comments do not count.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { presentFiles, repoRoot } from './serviceSources.js';
import { withoutTsComments } from './sourceComments.js';

const SOURCE = 'packages/services/recipe-service/src';

describe('the setting of the public-version switch', () => {
    it('is named by the config schema and by its one reader, and by nothing else', () => {
        const naming = presentFiles([SOURCE])
            .filter((file) => file.endsWith('.ts') && !file.includes('__tests__'))
            .filter((file) =>
                withoutTsComments(readFileSync(path.join(repoRoot, file), 'utf8'), file).includes(
                    'PUBLIC_VERSION_MARKETS',
                ),
            );

        expect([...naming].sort((a, b) => a.localeCompare(b))).toStrictEqual([
            `${SOURCE}/config/config.types.ts`,
            `${SOURCE}/import/publicVersion/publicVersionSwitch.ts`,
        ]);
    });
});
