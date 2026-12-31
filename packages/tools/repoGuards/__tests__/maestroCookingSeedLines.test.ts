// @vitest-environment node
/**
 * Repo guard: the lines of the seeded cooking recipe's first step, as the cooking-mode Maestro flow reads them.
 *
 * The flows read each line by its whole words, and a phone run is the only thing that reads a flow. So a change of the
 * seed's words stays green everywhere else. This splits the seeded step with the real splitter and requires each line
 * among the texts the flow asserts or taps.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { splitStepLines } from '@kitchensink/cooking-core';
import { deriveFixtureManifest } from '@kitchensink/e2e-seed';
import { describe, expect, it } from 'vitest';

import { REPO_ROOT, isRecord, parseFlow } from './maestroFlowYaml.js';

const FLOW = 'packages/apps/commise/mobile/.maestro/cooking/cookingModeFlow.yaml';

const INGREDIENTS_FLOW = 'packages/apps/commise/mobile/.maestro/cooking/cookingIngredients.yaml';

/** The whole words each `command` of a flow reads, with its anchors and escapes taken off. Pure. */
function* textsOf(value: unknown, command: string): Generator<string> {
    if (Array.isArray(value)) {
        for (const item of value) {
            yield* textsOf(item, command);
        }
    } else if (isRecord(value)) {
        for (const [key, item] of Object.entries(value)) {
            const text = isRecord(item) ? item['text'] : item;

            if (key === command && typeof text === 'string') {
                yield text.replace(/^\^|\$$/gu, '').replace(/\\(.)/gu, '$1');
            } else {
                yield* textsOf(item, command);
            }
        }
    }
}

const wordsOf = (flow: string, command: string): readonly string[] =>
    parseFlow(flow, readFileSync(join(REPO_ROOT, flow), 'utf8')).flatMap((document) => [...textsOf(document, command)]);

describe('the cooking flows read the seeded first step', () => {
    const step = deriveFixtureManifest('guard', 'android', 1).cookingRecipe.steps[0];
    const lines = splitStepLines(step?.instruction ?? '');

    it('which splits into exactly two lines', () => {
        expect(lines).toHaveLength(2);
    });

    it.each(lines.map((line, index) => [index + 1, line]))(
        'and cooking mode asserts line %i word for word',
        (_, line) => {
            expect(wordsOf(FLOW, 'assertVisible')).toContain(line);
        },
    );

    it('and the ingredients flow taps line 1 word for word', () => {
        expect(wordsOf(INGREDIENTS_FLOW, 'tapOn')).toContain(lines[0]);
    });
});
