/**
 * The web session on the Page look (`specs/008-cooking-mode/plan.md` section 11): where the focus goes after a move, what the page shows of the steps,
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
import { DONE_SETTLE_MS } from '../doneSettle.js';
import { BEHIND_DOCK_BEYOND_CLASS } from '../page/pageLayout.js';

const { Wrapper } = makeCookingWrapper();

const STEPS = [
    { stepNumber: 1, instruction: 'Chop the onion.' },
    { stepNumber: 2, instruction: 'Add the butter. Stir well.' },
    { stepNumber: 3, instruction: 'Roast the meat. Baste it.' },
];

const screenOf = (visit: string) => {
    const recipe = makeCookingRecipe({ id: 'page', status: RecipeStatus.PUBLISHED, steps: STEPS });

    return (
        <CookingScreen
            key={visit}
            read={{ kind: 'ready', recipe, viewerIsOwner: false }}
            recipeId="page"
            onLeave={vi.fn()}
            onEdit={vi.fn()}
            onHome={vi.fn()}
        />
    );
};

const open = async () => {
    const view = render(screenOf('first'), { wrapper: Wrapper });
    await settle();
    await settle();

    return {
        // The same providers, so the kept session is read again by a new screen.
        reopen: async () => {
            view.rerender(screenOf('again'));
            await settle();
            await settle();
        },
    };
};

const press = async (name: string | RegExp) => {
    await settle(() => {
        fireEvent.click(screen.getByRole('button', { name }));
    });
};

const focused = () => document.activeElement;

afterEach(() => {
    cleanup();
    vi.useRealTimers();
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

        if (document.activeElement instanceof HTMLElement) {
            document.activeElement.blur();
        }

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

describe('the focus the cook did not move', () => {
    it('stays on the box that was ticked', async () => {
        await open();
        await press(/^Next step/u);
        // The second line: the first is the one a move focuses, so it could not tell a tick from a move.
        const box = screen.getByRole('checkbox', { name: 'Stir well.' });
        box.focus();
        await settle(() => {
            fireEvent.click(box);
        });

        expect(focused()).toBe(screen.getByRole('checkbox', { name: 'Stir well.' }));
    });

    it('is not asked for by a kept session that opens on step 3 with a ticked line', async () => {
        const { reopen } = await open();
        await press(/^Next step/u);
        await press(/^Next step/u);
        await settle(() => {
            fireEvent.click(screen.getByRole('checkbox', { name: 'Baste it.' }));
        });

        if (document.activeElement instanceof HTMLElement) {
            document.activeElement.blur();
        }

        await reopen();

        expect(screen.getByRole('checkbox', { name: 'Baste it.' }).getAttribute('aria-checked')).toBe('true');
        expect(focused()).toBe(document.body);
    });

    it('goes to step 1’s words after Cook it again, from a session finished on step 3', async () => {
        await open();
        await press(/^Next step/u);
        await press(/^Next step/u);
        vi.useFakeTimers();
        await press('Finish');
        await settle(() => vi.advanceTimersByTime(DONE_SETTLE_MS + 50));
        await press('Cook it again');

        expect(focused()?.id).toBe(COOKING_STEP_FOCUS_ID);
        expect(focused()?.textContent).toContain('Chop the onion.');
    });
});

describe('the second tap of a double tap on Cook it again', () => {
    it('does not leave from Back on step 1 until Done’s wait has passed again', async () => {
        const onLeave = vi.fn();
        const recipe = makeCookingRecipe({ id: 'page', status: RecipeStatus.PUBLISHED, steps: STEPS });
        render(
            <CookingScreen
                read={{ kind: 'ready', recipe, viewerIsOwner: false }}
                recipeId="page"
                onLeave={onLeave}
                onEdit={vi.fn()}
                onHome={vi.fn()}
            />,
            { wrapper: Wrapper },
        );
        await settle();
        await settle();
        await press(/^Next step/u);
        await press(/^Next step/u);
        vi.useFakeTimers();
        await press('Finish');
        await settle(() => vi.advanceTimersByTime(DONE_SETTLE_MS));
        await press('Cook it again');

        await press('Back to the recipe');
        expect(onLeave).not.toHaveBeenCalled();

        await settle(() => vi.advanceTimersByTime(DONE_SETTLE_MS));
        await press('Back to the recipe');
        expect(onLeave).toHaveBeenCalledTimes(1);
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

    it('lays the calm ground over the whole width behind the Done dock', async () => {
        await open();
        await press(/^Next step/u);
        await press(/^Next step/u);
        await press('Finish');

        const behind = screen.getByRole('navigation').closest('[data-cooking-foot]')?.parentElement;

        expect(behind?.className).toContain(BEHIND_DOCK_BEYOND_CLASS.paperCalm);
    });

    it('ends with Cook it again, quiet, before a filled Back to the recipe', async () => {
        await open();
        await press(/^Next step/u);
        await press(/^Next step/u);
        await press('Finish');

        const [again, back] = within(screen.getByRole('navigation')).getAllByRole('button');

        expect([again?.textContent, back?.textContent]).toEqual(['Cook it again', 'Back to the recipe']);
        expect(again?.className).not.toContain('bg-action');
        expect(back?.className).toContain('bg-action');
    });

    it('mutes a ticked line and never strikes it through', async () => {
        await open();
        await press(/^Next step/u);
        const box = screen.getByRole('checkbox', { name: 'Add the butter.' });

        await settle(() => {
            fireEvent.click(box);
        });

        expect(box.getAttribute('aria-checked')).toBe('true');
        expect(box.innerHTML).toContain('text-ink-muted');
        expect(box.innerHTML).not.toContain('line-through');
    });

    it('draws the coming step as words, never a control', async () => {
        await open();

        expect(screen.queryByRole('checkbox')).toBeNull();
        expect(screen.getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual([
            'Exit cooking mode',
            'Back to the recipe',
            'Next step, step 2',
        ]);
    });
});

// The rule ends a step that has no timer. Where Start or the started line stands, it is the divider (R31).
describe('the rule under the step', () => {
    const TIMED = [
        { stepNumber: 1, instruction: 'Chop the onion.' },
        { stepNumber: 2, instruction: 'Roast for 40 min.', timerSeconds: 2400 },
    ];
    const rules = () => screen.getByRole('region', { name: /^Step\s/u }).querySelectorAll('.h-px.bg-line-rule').length;

    it('stands on a step with no timer, and not where Start or the started line stands', async () => {
        const recipe = makeCookingRecipe({ id: 'page', status: RecipeStatus.PUBLISHED, steps: TIMED });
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
        expect(rules()).toBe(1);

        await press(/^Next step/u);
        expect(rules()).toBe(0);

        await press(/^Start \d/u);
        expect(rules()).toBe(0);
    });
});
