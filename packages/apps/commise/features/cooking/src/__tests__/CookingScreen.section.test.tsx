/**
 * The timer section on the web cooking page: Start under the step, the section in the dock, the moves that close it, and
 * the Finish question (R31, AE18, AE45). Real store, real copy.
 *
 * Mutation lens: keep the section open over a new step, finish past a running timer, take the focus from the Undo on the
 * end screen, or let Back on the question move a step, and a row fails.
 */
import { stepDigestsOf } from '@kitchensink/cooking-core';
import { RecipeStatus } from '@kitchensink/recipe-core';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeCookingRecipe } from '../__fixtures__/makeCookingRecipe.js';
import { makeCookingWrapper } from '../__fixtures__/makeCookingWrapper.js';
import { settle } from '../__fixtures__/settleKept.js';
import { COOKING_STEP_FOCUS_ID } from '../cookingFocusIds.js';
import { CookingScreen } from '../CookingScreen.js';
import { DONE_SETTLE_MS } from '../doneSettle.js';

const STEPS = [
    { stepNumber: 1, instruction: 'Roast for 20 min.', timerSeconds: 1200 },
    { stepNumber: 2, instruction: 'Serve.' },
];

async function setup(steps = STEPS) {
    const { Wrapper, store } = makeCookingWrapper();
    const read = {
        kind: 'ready' as const,
        recipe: makeCookingRecipe({ id: 'r1', status: RecipeStatus.PUBLISHED, steps }),
        viewerIsOwner: true,
    };

    render(<CookingScreen read={read} recipeId="r1" onLeave={vi.fn()} onEdit={vi.fn()} onHome={vi.fn()} />, {
        wrapper: Wrapper,
    });
    await act(async () => {
        await Promise.resolve();
    });
    await settle();

    return { store };
}

const press = async (name: string | RegExp): Promise<void> => {
    await settle(() => fireEvent.click(screen.getByRole('button', { name })));
};

const button = (name: string | RegExp) => screen.queryByRole('button', { name });

const startAndNext = async (): Promise<void> => {
    await press('Start 20 min');
    await press(/^Next step, step 2/u);
};

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});

afterEach(() => {
    vi.useRealTimers();
});

describe('the step’s Start', () => {
    it('starts the timer, draws the closed bar, and stands as the started line', async () => {
        const { store } = await setup();

        await press('Start 20 min');

        expect(store.getSnapshot().timers).toHaveLength(1);
        expect(button('Start 20 min')).toBeNull();
        expect(button(/Open\.$/u)).not.toBeNull();
        expect(document.activeElement?.textContent).toContain('20 min timer started');
    });
});

describe('a step with no words before the timed step', () => {
    it('gives the timer the digest of the step that was pressed, and that step says started', async () => {
        const steps = [
            { stepNumber: 1, instruction: '  ' },
            { ...STEPS[0]!, stepNumber: 2 },
        ];
        const { store } = await setup(steps);

        await press('Start 20 min');

        expect(store.getSnapshot().timers[0]).toMatchObject({ stepIndex: 0, stepDigest: stepDigestsOf(steps)[0] });
        expect(document.activeElement?.textContent).toContain('20 min timer started');
    });
});

describe('the open section on the page', () => {
    it('closes on Next step, and the focus goes to the new step', async () => {
        await setup();
        await press('Start 20 min');
        await press(/Open\.$/u);

        await press(/^Next step, step 2/u);

        expect(button('Close')).toBeNull();
        expect(button(/Open\.$/u)).not.toBeNull();
        expect(document.activeElement?.id).toBe(COOKING_STEP_FOCUS_ID);
    });

    it('closes on Escape, with the focus on the closed bar', async () => {
        await setup();
        await press('Start 20 min');
        await press(/Open\.$/u);

        await settle(() => fireEvent.keyDown(screen.getByRole('button', { name: 'Close' }), { key: 'Escape' }));

        expect(button('Close')).toBeNull();
        expect(document.activeElement).toBe(button(/Open\.$/u));
    });
});

describe('Finish with a timer running', () => {
    const askToFinish = async (): Promise<{ store: Awaited<ReturnType<typeof setup>>['store'] }> => {
        const made = await setup();
        await startAndNext();
        await press(/^Finish/u);

        return made;
    };

    it('asks in place of the buttons; Back closes the question on the last step', async () => {
        await askToFinish();

        expect(screen.getByRole('heading', { name: '1 timer still running' })).toBe(document.activeElement);
        expect(button(/^Finish/u)).toBeNull();

        await press(/^Back/u);

        expect(button('Stop it')).toBeNull();
        expect(button(/^Finish/u)).not.toBeNull();
    });

    it('Keep it opens the end screen with the timer in the section', async () => {
        const { store } = await askToFinish();

        await press('Keep it');

        expect(store.getSnapshot().timers).toHaveLength(1);
        expect(button('Cook it again')).not.toBeNull();
        expect(button(/Open\.$/u)).not.toBeNull();
    });

    it('Stop it opens the end screen with no section', async () => {
        const { store } = await askToFinish();

        await press('Stop it');

        expect(store.getSnapshot().timers).toHaveLength(0);
        expect(button('Cook it again')).not.toBeNull();
        expect(button(/Open\.$/u)).toBeNull();
    });

    it('Cancel of the last timer opens the end screen under the Undo, which keeps the focus (AE45)', async () => {
        const { store } = await askToFinish();
        await press(/Open\.$/u);

        await press(/^Cancel .* timer$/u);
        await settle(() => {
            vi.advanceTimersByTime(DONE_SETTLE_MS);
        });

        expect(button('Cook it again')).not.toBeNull();
        expect(document.activeElement).toBe(button(/^Undo, /u));

        await press(/^Undo, /u);

        expect(store.getSnapshot().timers).toHaveLength(1);
        expect(button('Cook it again')).not.toBeNull();
    });
});
