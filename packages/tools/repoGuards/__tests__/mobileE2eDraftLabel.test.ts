/**
 * A draft pull request never starts the Maestro tier through the `mobile-e2e` label (901-A1, plan select): the label
 * alone is not enough while the PR is a draft. Both places that read the label (the app build and `run_mobile_maestro`)
 * carry the draft term; a mutant that drops it from either fails here.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import yaml from 'yaml';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const LABEL = "contains(github.event.pull_request.labels.*.name, 'mobile-e2e')";
const NOT_DRAFT = '!github.event.pull_request.draft';

interface Workflow {
    readonly on: { readonly pull_request: { readonly types: readonly string[] } };
    readonly jobs: Readonly<Record<string, unknown>>;
}

/** One workflow file, parsed. Impure: reads the working tree. */
const load = (name: string): Workflow =>
    yaml.parse(readFileSync(join(ROOT, '.github/workflows', name), 'utf8')) as Workflow;

/** An expression with its whitespace runs collapsed, so a line wrap cannot hide or fake a term. */
const flat = (expression: string): string => expression.replace(/\s+/gu, ' ');

/** Every string under a value that reads the label, keyed by its path (job, key, list index). Pure. */
const labelSites = (value: unknown, where: string): readonly (readonly [string, string])[] => {
    if (typeof value === 'string') {
        return flat(value).includes(LABEL) ? [[where, flat(value)]] : [];
    }

    if (typeof value !== 'object' || value === null) {
        return [];
    }

    return Object.entries(value).flatMap(([key, child]) => labelSites(child, where === '' ? key : `${where}.${key}`));
};

describe('the mobile-e2e label does not start Maestro on a draft', () => {
    const sites = new Map(labelSites(load('_ci.yml').jobs, ''));

    it('finds exactly the two places that read the label, so a third is checked too', () => {
        expect([...sites.keys()].sort((a, b) => a.localeCompare(b))).toEqual([
            'deployed-tiers.with.run_mobile_maestro',
            'mobile-app-build.if',
        ]);
    });

    it.each([...sites.entries()])('puts the draft term right after the label in %s', (_where, expression) => {
        expect(expression).toContain(`${LABEL} && ${NOT_DRAFT} &&`);
    });
});

describe('a draft marked ready runs CI again', () => {
    it('lists ready_for_review beside the default types, so the verdict of the draft does not stand', () => {
        const listed = load('ci-pr.yml').on.pull_request.types;

        expect(listed).toEqual(expect.arrayContaining(['opened', 'synchronize', 'reopened', 'ready_for_review']));
    });
});
