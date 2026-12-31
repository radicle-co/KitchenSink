// @vitest-environment node
/**
 * Repo guard: the lines of the seeded cooking recipe's first step, as the cooking-mode Maestro flow reads them.
 *
 * The flow asserts each line by its whole words, and a phone run is the only thing that reads the flow. So a change of
 * the seed's words stays green everywhere else. This splits the seeded step with the real splitter and requires each
 * line to be matched by one of the flow's anchored selectors.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { splitStepLines } from '@kitchensink/cooking-core';
import { deriveFixtureManifest } from '@kitchensink/e2e-seed';
import { describe, expect, it } from 'vitest';

import { REPO_ROOT, isRecord, parseFlow } from './maestroFlowYaml.js';

const FLOW = 'packages/apps/commise/mobile/.maestro/cooking/cookingModeFlow.yaml';

/**
 * Every `^…$` text in a parsed flow. A wildcard or a partial selector could match any line, so it proves none, and a
 * `${…}` one is filled in by Maestro. Pure.
 */
function* anchored(value: unknown): Generator<string> {
    if (typeof value === 'string') {
        if (value.startsWith('^') && value.endsWith('$') && !value.includes('.*') && !value.includes('${')) {
            yield value;
        }
    } else if (Array.isArray(value)) {
        for (const item of value) {
            yield* anchored(item);
        }
    } else if (isRecord(value)) {
        for (const item of Object.values(value)) {
            yield* anchored(item);
        }
    }
}

describe('the cooking-mode flow reads the seeded first step', () => {
    const step = deriveFixtureManifest('guard', 'android', 1).cookingRecipe.steps[0];
    const lines = splitStepLines(step?.instruction ?? '');
    const selectors = parseFlow(FLOW, readFileSync(join(REPO_ROOT, FLOW), 'utf8')).flatMap((document) => [
        ...anchored(document),
    ]);

    it('which splits into exactly two lines', () => {
        expect(lines).toHaveLength(2);
    });

    it.each(lines.map((line, index) => [index + 1, line]))('and matches line %i by its whole words', (_, line) => {
        expect(selectors.some((selector) => new RegExp(selector, 'u').test(line))).toBe(true);
    });
});

describe('the selectors that count', () => {
    it('are the anchored ones that can fail to match a line', () => {
        expect([...anchored(['^One line\\.$', '^.*$', '^Rub .*$', '^${E2E_RECIPE_COOKING}$', 'Rub'])]).toEqual([
            '^One line\\.$',
        ]);
    });
});
