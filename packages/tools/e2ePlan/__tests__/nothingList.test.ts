/**
 * The nothing-list (SELECT-R9, R9a): the folders whose change selects no phone flow, and the order that keeps a
 * narrower rule from winning over a wider one. Each table row is a mutant: M2 (a service source file read as a test
 * file), M3 (the list before the config rules), M4 (an unknown file selects nothing) and M5 (a new top-level folder).
 */
import { describe, expect, it } from 'vitest';

import { classifyPath } from '../src/impactPolicy.js';
import { planChange, type TierModel } from '../src/planChange.js';
import { parsePlanJson, toPlanJson } from '../src/planJson.js';
import { renderPlan } from '../src/render.js';
import type { Plan } from '../src/selection.js';

const kindFor = (path: string): string => classifyPath(path, 'mobile')?.kind ?? 'graph';

describe('the nothing-list, mobile tier', () => {
    it.each([
        'docs/mockups/screens/screenHome.html',
        'specs/001-commise-recipe-app/mockup.json',
        '.specify/templates/plan.sh',
        '.claude/settings.json',
        'tooling/codeQuality/scan.mjs',
        'packages/tools/designArtifact/src/cards/cardComponents.ts',
        'packages/tools/docgen-components/src/index.ts',
        'packages/tools/recipeStateDoc/bin/generate.ts',
        'packages/services/recipe-service/tests/support/mockedRecipeApp.ts',
        'packages/services/recipe-service/src/foods/__fixtures__/food.ts',
        'packages/services/new-service/tests/flows.json',
    ])('selects nothing for %s', (path) => {
        expect(kindFor(path)).toBe('irrelevant');
    });

    it.each([
        ['a service source file', 'packages/services/recipe-service/src/queries.ts'],
        ['a new service source file', 'packages/services/new-service/src/main.ts'],
        ['a name that only contains "tests"', 'packages/services/recipe-service/src/contests.ts'],
        ['config inside a listed folder', 'tooling/turbo.json'],
        ['a Playwright config in a service test folder', 'packages/services/recipe-service/tests/playwright.config.ts'],
        ['a wire schema', 'packages/schemas/recipe/src/schemas.ts'],
        ['the lockfile', 'package-lock.json'],
    ])('runs everything for %s', (_name, path) => {
        expect(kindFor(path)).toBe('global');
    });

    it.each([
        ['an invented top-level folder', 'brandNewFolder/thing.ts'],
        ['a tool package manifest, which the stack reads', 'packages/tools/designArtifact/package.json'],
        ['the door', 'packages/tools/local-sandbox/bin/maestroLanes.ts'],
        ['the planner', 'packages/tools/e2ePlan/src/planChange.ts'],
        ['shared infrastructure', 'packages/infra/global/lib/DataStack.ts'],
        ['a folder that only starts like a listed one', 'docsite/page.ts'],
    ])('leaves %s to the graph, which runs everything when it cannot place it', (_name, path) => {
        expect(kindFor(path)).toBe('graph');
    });
});

describe('the nothing-list is the phone tier only', () => {
    it.each(['docs/mockups/screens/screenHome.html', 'tooling/codeQuality/scan.mjs', '.claude/settings.json'])(
        'leaves %s to the web graph',
        (path) => {
            expect(classifyPath(path, 'web')).toBeUndefined();
        },
    );

    const blind = (name: TierModel['name']): TierModel => ({
        name,
        screens: [],
        tests: [],
        coverage: new Map(),
        reachFile: () => undefined,
        belongsToOtherPlatform: () => false,
        shippingImportersOf: () => [],
        problems: [],
    });

    it('keeps each tier`s own answer for one file', async () => {
        const plan = await planChange(
            ['docs/mockups/screens/screenHome.html'],
            () =>
                Promise.resolve({
                    web: blind('web'),
                    mobile: blind('mobile'),
                    serviceDirs: [],
                    isTestSupport: () => false,
                }),
            { fullSuite: false },
        );

        expect(plan.web.kind).toBe('all');
        expect(plan.mobile).toEqual({ kind: 'some', picks: [] });
    });
});

describe('the plan names each file it selected no flow for (R12.3)', () => {
    const load = (): Promise<never> => Promise.reject(new Error('no graph is needed'));

    it('lists them, in order, when the phone tier narrows', async () => {
        const plan = await planChange(['specs/a.md', 'README.md'], load, { fullSuite: false });

        expect(plan.skipped).toEqual(['README.md', 'specs/a.md']);
    });

    it('lists nothing when the phone tier runs everything, because nothing was skipped', async () => {
        const plan = await planChange(['README.md', 'package.json'], load, { fullSuite: false });

        expect(plan.mobile.kind).toBe('all');
        expect(plan.skipped).toBeUndefined();
    });

    it('prints each name, and carries them in the JSON', () => {
        const plan: Plan = {
            web: { kind: 'some', picks: [] },
            mobile: { kind: 'some', picks: [] },
            warnings: [],
            skipped: ['tooling/x.mjs'],
        };

        expect(renderPlan(plan, { web: [], mobile: [] }, { base: 'b', changed: 1 })).toContain('tooling/x.mjs');
        expect(
            parsePlanJson(toPlanJson(plan, { base: { kind: 'ref', ref: 'r' }, treeAtStart: null, previous: null })),
        ).toMatchObject({ skipped: ['tooling/x.mjs'] });
    });
});
