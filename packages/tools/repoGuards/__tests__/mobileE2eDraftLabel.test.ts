/**
 * A draft pull request never starts the Maestro tier through the `mobile-e2e` label (901-A1, plan select): the label
 * alone is not enough while the PR is a draft. Both places that read the label (the app build and `run_mobile_maestro`)
 * carry the draft term; a mutant that drops it from either fails here.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const CI = readFileSync(
    join(fileURLToPath(new URL('../../../../', import.meta.url)), '.github/workflows/_ci.yml'),
    'utf8',
);
const LABEL = "contains(github.event.pull_request.labels.*.name, 'mobile-e2e')";
const DRAFT = '!github.event.pull_request.draft';

describe('the mobile-e2e label does not start Maestro on a draft', () => {
    const sites = CI.split('\n').filter((line) => line.includes(LABEL) && !line.trimStart().startsWith('#'));

    it('finds the two places that read the label', () => {
        expect(sites).toHaveLength(2);
    });

    it.each([0, 1])('puts the draft term in the same expression as the label, site %i', (index) => {
        expect(sites[index]).toContain(DRAFT);
    });
});

describe('a draft marked ready runs CI again', () => {
    const PR_WORKFLOW = readFileSync(
        join(fileURLToPath(new URL('../../../../', import.meta.url)), '.github/workflows/ci-pr.yml'),
        'utf8',
    );
    const types = /^\s{4}pull_request:\n(?:\s{8}.*\n)*?\s{8}types:\s*\[([^\]]*)\]/mu.exec(PR_WORKFLOW)?.[1] ?? '';

    it('lists ready_for_review beside the default types, so the verdict of the draft does not stand', () => {
        const listed = types.split(',').map((type) => type.trim());

        expect(listed).toEqual(expect.arrayContaining(['opened', 'synchronize', 'reopened', 'ready_for_review']));
    });
});
