/**
 * The planned flow ids are the ids the door refuses against and the runner is given, so each must be a flow the runner
 * can run: a `.maestro` file of exactly that name.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { plannedFlows } from '../src/plannedFlows.js';

const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

describe('plannedFlows: the ids the runner really runs', () => {
    const flows = plannedFlows(REPO_ROOT);

    it('holds a known flow under its full id', () => {
        expect(flows).toContain('recipes/sourceStatementPaidSite');
    });

    it('names a flow file for every id', () => {
        const maestro = path.join(REPO_ROOT, 'packages/apps/commise/mobile/.maestro');

        expect(flows.filter((flow) => !existsSync(path.join(maestro, `${flow}.yaml`)))).toEqual([]);
    });
});
