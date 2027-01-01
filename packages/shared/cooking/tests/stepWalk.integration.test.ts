import { RecipeStatus, recipeStepSchema } from '@kitchensink/recipe-core';
import type { RecipeStep } from '@kitchensink/recipe-core';
import { describe, expect, it } from 'vitest';

import {
    allLinesTicked,
    cookLinkOutcome,
    cookingStepsOf,
    focusLineIndex,
    isCookable,
    linePlace,
    stepPlace,
    tickedLineCount,
} from '@kitchensink/cooking-core';
import type { CookingStep, LineTicks } from '@kitchensink/cooking-core';
import { GOLDEN_CORPUS_STEPS } from '../src/__fixtures__/stepLinesGolden.js';

/**
 * The composed walk through the package's PUBLIC surface: recipe steps parsed by recipe-core's own zod →
 * `cookingStepsOf` (the real splitter) → the entry specification → the place and the focus line of every step.
 * No module is mocked; this is the seam a unit test of each piece cannot see (the step count the
 * entry rule reads is the one the walk takes, and the line count the ticks are bounded by is the one the splitter
 * produced).
 *
 * The recipes are the public-domain 1919 recipes of the splitter's golden fixture, so every step and line is real
 * cookbook text.
 */

const RECIPE_ID = '01JCOOKINGWALK0000000000AA';

function parsedSteps(instructions: readonly string[]): RecipeStep[] {
    return instructions.map((instruction, index) =>
        recipeStepSchema.parse({
            id: `01JCOOKINGWALK00000000${String(index).padStart(4, '0')}`,
            recipeId: RECIPE_ID,
            stepNumber: index + 1,
            instruction,
        }),
    );
}

const GOLDEN_RECIPES: ReadonlyMap<string, readonly string[]> = GOLDEN_CORPUS_STEPS.reduce((recipes, step) => {
    recipes.set(step.recipe, [...(recipes.get(step.recipe) ?? []), step.text]);

    return recipes;
}, new Map<string, string[]>());

/** Ticks every line of one step in focus order, asserting the focus moves to the next line each time. */
function tickEveryLine(ticks: LineTicks, stepIndex: number, steps: readonly CookingStep[]): LineTicks {
    const step = steps[stepIndex];

    if (step === undefined) {
        throw new Error(`no step ${stepIndex}`);
    }

    let next = ticks;

    for (let line = 0; line < step.lines.length; line++) {
        expect(focusLineIndex(next, stepIndex, steps)).toBe(line);
        expect(linePlace(line, step)?.position ?? 1).toBe(line + 1);
        next = { ticked: [...next.ticked, { stepIndex, lineIndex: line }] };
    }

    expect(allLinesTicked(next, stepIndex, steps)).toBe(true);

    return next;
}

describe('stepWalk — every 1919 fixture recipe walked from Start to the last step', () => {
    it.each([...GOLDEN_RECIPES.keys()])('%s', (title) => {
        const steps = cookingStepsOf(parsedSteps(GOLDEN_RECIPES.get(title) ?? []));
        const total = steps.length;
        const golden = GOLDEN_CORPUS_STEPS.filter((step) => step.recipe === title);

        expect(total).toBe(golden.length);
        expect(isCookable({ status: RecipeStatus.PUBLISHED, stepCount: total })).toBe(true);
        expect(
            cookLinkOutcome({ status: RecipeStatus.PUBLISHED, stepCount: total, isOwner: false, readable: true }),
        ).toBe('cook');

        let ticks: LineTicks = { ticked: [] };

        for (const [stepIndex, step] of steps.entries()) {
            expect(stepPlace(stepIndex, steps)).toMatchObject({ position: stepIndex + 1, total });
            expect(step.lines.join(' ')).toBe(golden[stepIndex]?.text);

            ticks = tickEveryLine(ticks, stepIndex, steps);
        }

        expect(steps.map((_step, stepIndex) => tickedLineCount(ticks, stepIndex))).toEqual(
            steps.map((step) => step.lines.length),
        );
    });
});

describe('stepWalk — a blank step is not a step for the cook', () => {
    it('[text, blank, text, text]: the second step has step number 3 and is Step 2 of 3', () => {
        const steps = cookingStepsOf(parsedSteps(['Mix the dough.', '   ', 'Knead it well.', 'Bake the loaf.']));

        expect(steps).toHaveLength(3);
        expect(steps[1]?.stepNumber).toBe(3);
        expect(stepPlace(1, steps)).toMatchObject({ position: 2, total: 3 });
    });

    it('a recipe whose steps are all blank is not cookable, and its cook link shows no steps', () => {
        const stepCount = cookingStepsOf(parsedSteps([' ', '\n'])).length;

        expect(isCookable({ status: RecipeStatus.PUBLISHED, stepCount })).toBe(false);
        expect(cookLinkOutcome({ status: RecipeStatus.PUBLISHED, stepCount, isOwner: true, readable: true })).toBe(
            'noSteps',
        );
    });
});
