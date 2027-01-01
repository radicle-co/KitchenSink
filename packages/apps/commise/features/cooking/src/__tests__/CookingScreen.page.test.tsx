/**
 * The web session on the Page look (plan 0019, C1): where the focus goes after a move, what the page shows of the steps,
 * and the one button for the step forward.
 *
 * Mutation lens: keep the focus on the button, ask for it on opening, say the step twice, rename Next step once every
 * line is ticked, or lose the coming step, and a row fails.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { RecipeStatus } from '@kitchensink/recipe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeCookingRecipe } from '../__fixtures__/makeCookingRecipe.js';
import { makeCookingWrapper } from '../__fixtures__/makeCookingWrapper.js';
import { settle } from '../__fixtures__/settleKept.js';
import { CookingScreen } from '../CookingScreen.js';
import { COOKING_STEP_FOCUS_ID } from '../cookingFocusIds.js';

const { Wrapper } = makeCookingWrapper();

const STEPS = [
    { stepNumber: 1, instruction: 'Chop the onion.' },
    { stepNumber: 2, instruction: 'Add the butter. Stir well.' },
    { stepNumber: 3, instruction: 'Roast for 40 min.' },
];

const open = async () => {
    const recipe = makeCookingRecipe({ id: 'page', status: RecipeStatus.PUBLISHED, steps: STEPS });
    render(
        <CookingScreen
            read={{ kind: 'ready', recipe, viewerIsOwner: false }}
            recipeId="page"
            onLeave={vi.fn()}
            onEdit={vi.fn()}
            onHome={vi.fn()}
        />,
        { wrapper: Wrapper },
    );
    await settle();
    await settle();
};

const press = async (name: string | RegExp) => {
    await settle(() => {
        fireEvent.click(screen.getByRole('button', { name }));
    });
};

const focused = () => document.activeElement;

afterEach(() => {
    cleanup();
    window.localStorage.clear();
});

describe('the focus after a move', () => {
    it('does not move the focus when cooking opens', async () => {
        await open();

        expect(focused()).toBe(document.body);
    });

    it('puts it on the new step’s words after Next step, Back and an arrow key', async () => {
        await open();

        await press(/^Next step/u);
        expect(focused()?.id).toBe(COOKING_STEP_FOCUS_ID);
        expect(focused()?.textContent).toContain('Add the butter.');

        await press(/^Back to step 1/u);
        expect(focused()?.textContent).toContain('Chop the onion.');

        (document.activeElement as HTMLElement).blur();
        await settle(() => {
            fireEvent.keyDown(document.body, { key: 'ArrowRight' });
        });
        expect(focused()?.textContent).toContain('Add the butter.');
    });

    it('says the step once: no live region repeats its words', async () => {
        await open();
        await press(/^Next step/u);

        expect(screen.queryByText(/Step 2 of 3\. /u)).toBeNull();
    });
});

describe('the page', () => {
    it('shows the coming step under the current one', async () => {
        await open();

        expect(screen.getAllByText(/Then step\s2/u).length).toBeGreaterThan(0);
        expect(screen.getByRole('region', { name: 'Step\u00a01 of 3' }).textContent).toContain('Chop the onion.');
    });

    it('keeps the name Next step when every line of the step is ticked', async () => {
        await open();
        await press(/^Next step/u);
        await settle(() => {
            fireEvent.click(screen.getByRole('checkbox', { name: 'Add the butter.' }));
        });
        await settle(() => {
            fireEvent.click(screen.getByRole('checkbox', { name: 'Stir well.' }));
        });

        const nav = within(screen.getByRole('navigation'));

        expect(nav.getByRole('button', { name: 'Next step, step 3' }).textContent).toBe('Next step');
        // Both rows stay: a tick moves nothing.
        expect(screen.getAllByRole('checkbox')).toHaveLength(2);
    });

    it('ends with the last words under the last step and one Finish button', async () => {
        await open();
        await press(/^Next step/u);
        await press(/^Next step/u);

        expect(screen.getAllByText('This is the last step.').length).toBeGreaterThan(0);
        expect(within(screen.getByRole('navigation')).getByRole('button', { name: 'Finish' })).toBeTruthy();
    });
});
