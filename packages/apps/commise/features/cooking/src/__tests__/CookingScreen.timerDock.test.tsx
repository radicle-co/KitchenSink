import { RecipeStatus } from '@kitchensink/recipe-core';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { settle } from '../__fixtures__/settleKept.js';
import { makeCookingRecipe } from '../__fixtures__/makeCookingRecipe.js';
import { makeCookingWrapper } from '../__fixtures__/makeCookingWrapper.js';
import { COOKING_STEP_FOCUS_ID } from '../cookingFocusIds.js';
import { CookingScreen } from '../CookingScreen.js';
import { COOKING_FOOT_ID } from '../CookingFootInsets.js';
import { DONE_SETTLE_MS } from '../doneSettle.js';

/**
 * The timer section on the web cooking screen: Start under a step that has a length, the section it starts, where the
 * focus goes after each press, and what is left after Cancel and Stop. Real store, real copy.
 * Mutation lens: a Start under a step with no length, a Start that leaves the focus behind, a Cancel that does not put
 * it on the row's Undo, and a ring that does not put Stop under the cook's focus each fail a row here.
 */
const MINUTE = 60_000;
const STEPS = [
    { stepNumber: 1, instruction: 'Chop the onion.' },
    { stepNumber: 2, instruction: 'Roast for 20 min.', timerSeconds: 1200 },
    { stepNumber: 3, instruction: 'Serve.' },
];

async function setup() {
    const { Wrapper, store } = makeCookingWrapper();
    const read = {
        kind: 'ready' as const,
        recipe: makeCookingRecipe({ id: 'r1', status: RecipeStatus.PUBLISHED, steps: STEPS }),
        viewerIsOwner: true,
    };

    const { container } = render(
        <CookingScreen read={read} recipeId="r1" onLeave={vi.fn()} onEdit={vi.fn()} onHome={vi.fn()} />,
        { wrapper: Wrapper },
    );
    await act(async () => {});
    await act(async () => {});
    await settle();

    return { store, container };
}

const press = async (name: string | RegExp): Promise<void> => {
    await settle(() => fireEvent.click(screen.getByRole('button', { name })));
};

const openSection = async (): Promise<void> => {
    await press(/Open\.$/u);
};

const goToRoast = async (): Promise<void> => {
    await press(/^Next step, step 2/u);
};

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});

afterEach(() => {
    vi.useRealTimers();
});

describe('CookingScreen: the timer dock', () => {
    it('draws no section while no timer is live', async () => {
        await setup();

        expect(screen.queryByRole('button', { name: /Open\.$/u })).toBeNull();

        await goToRoast();
        await press('Start 20 min');

        expect(screen.getByRole('button', { name: /Open\.$/u })).toBeTruthy();
    });

    it('draws the section inside the page’s dock', async () => {
        await setup();
        await goToRoast();
        await press('Start 20 min');
        const dock = document.getElementById(COOKING_FOOT_ID);

        expect(dock?.contains(screen.getByRole('button', { name: /Open\.$/u }))).toBe(true);
    });

    it('offers no timer on a step with no length', async () => {
        await setup();

        expect(screen.queryByRole('button', { name: /^Start \d/ })).toBeNull();
    });

    it('offers the step length, starts it on a press, and puts focus on the started line', async () => {
        await setup();
        await goToRoast();

        await press('Start 20 min');

        expect(document.activeElement?.textContent).toContain('20 min timer started');
        expect(screen.queryByRole('button', { name: /^Start \d/ })).toBeNull();
    });

    it('keeps the cook’s place when Pause becomes Resume', async () => {
        await setup();
        await goToRoast();
        await press('Start 20 min');
        await openSection();
        await press(/^Pause /);

        expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Resume / }));
    });

    it('Cancel says so in the row, returns the offer, and puts focus on the row’s Undo', async () => {
        await setup();
        await goToRoast();
        await press('Start 20 min');
        await openSection();
        await press(/^Cancel /);

        expect(screen.getByText('Timer cancelled')).toBeTruthy();
        expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Undo, / }));

        await press('Close');

        expect(screen.getByRole('button', { name: 'Start 20 min' })).toBeTruthy();
    });

    it('Undo brings the timer back with focus on its primary control', async () => {
        await setup();
        await goToRoast();
        await press('Start 20 min');
        await openSection();
        await press(/^Cancel /);
        await press(/^Undo, /);

        expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Pause / }));
    });

    it('a ring opens the alarm, and Stop alarm takes the timer away', async () => {
        const { store } = await setup();
        const disconnect = store.connect();
        await goToRoast();
        await press('Start 20 min');
        act(() => {
            vi.advanceTimersByTime(21 * MINUTE);
        });

        // The ring opens the alarm dialog, which holds the Stop that takes the timer away (the dock row sits behind it).
        expect(screen.getByRole('alertdialog')).toBeTruthy();
        expect(screen.getByRole('alertdialog').textContent).toContain('20 min timer done');
        expect(screen.getByRole('alertdialog').textContent).toContain('Roast timer');

        await press(/^Stop alarm/);

        expect(store.getSnapshot().timers).toEqual([]);
        disconnect();
    });
});

describe('CookingScreen: a timer that ends on its own (decisions/0138 section 10)', () => {
    const ring = (): void => {
        act(() => {
            vi.advanceTimersByTime(21 * MINUTE);
        });
    };

    const start = async () => {
        const { store } = await setup();
        const disconnect = store.connect();
        await goToRoast();
        await press('Start 20 min');
        await openSection();
        act(() => {
            screen.getByRole('button', { name: /^Pause / }).focus();
        });

        return disconnect;
    };

    it('puts focus on Stop alarm when the timer ends while its Pause holds focus', async () => {
        const disconnect = await start();

        expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Pause / }));

        ring();

        expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Stop alarm/ }));
        disconnect();
    });

    it('puts focus on Stop alarm when the timer ends while its Cancel holds focus', async () => {
        const disconnect = await start();
        act(() => {
            screen.getByRole('button', { name: /^Cancel / }).focus();
        });

        ring();

        expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Stop alarm/ }));
        disconnect();
    });

    it('after Cancel, Undo and a ring, the alarm takes focus whatever the cook had focused', async () => {
        const disconnect = await start();
        act(() => {
            screen.getByRole('button', { name: /^Cancel / }).focus();
        });
        await press(/^Cancel /);
        await press(/^Undo, /);
        act(() => {
            screen.getByRole('button', { name: /^Back/ }).focus();
        });

        ring();

        expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Stop alarm/ }));
        disconnect();
    });

    it('puts focus on Stop alarm even when focus was on another control', async () => {
        const disconnect = await start();
        act(() => {
            screen.getByRole('button', { name: /^Back/ }).focus();
        });

        ring();

        expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Stop alarm/ }));
        disconnect();
    });
});

describe('CookingScreen: Stop on a step', () => {
    it('leaves the focus ring on the offer, not on the page', async () => {
        const { store } = await setup();
        const disconnect = store.connect();
        await goToRoast();
        await press('Start 20 min');
        act(() => {
            vi.advanceTimersByTime(21 * MINUTE);
        });
        act(() => {
            screen.getByRole('button', { name: /^Stop alarm/ }).focus();
        });

        await press(/^Stop alarm/);
        // Radix hands focus back one timer tick after the dialog unmounts.
        act(() => {
            vi.advanceTimersByTime(1);
        });

        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Start 20 min' }));
        disconnect();
    });
});

describe('CookingScreen: focus on Done', () => {
    /** Starts the Roast timer and finishes the recipe, so Done shows with the timer's row in the dock. */
    const timeThenFinish = async (): Promise<void> => {
        await goToRoast();
        await press('Start 20 min');
        await press(/^Next step, step 3/u);
        await press(/^Finish/u);
        await press('Keep it');
    };

    const title = () => screen.getByRole('heading', { name: /steps? done/iu });

    it('keeps the focus on the row’s Undo when Cancel takes the last timer on Done', async () => {
        await setup();
        await timeThenFinish();
        await openSection();

        await press(/^Cancel /);

        expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Undo, / }));
    });

    it('puts focus on the title when Stop takes the last row away on Done', async () => {
        const { store } = await setup();
        const disconnect = store.connect();
        await timeThenFinish();
        act(() => {
            vi.advanceTimersByTime(21 * MINUTE);
        });
        screen.getByRole('button', { name: /^Stop alarm/ }).focus();

        await press(/^Stop alarm/);
        act(() => {
            vi.advanceTimersByTime(1);
        });

        expect(document.activeElement).toBe(title());
        disconnect();
    });

    it('leaves no request behind: after Cook again step 1 holds focus as it does, and a second Done takes it once', async () => {
        const focused = vi.spyOn(HTMLElement.prototype, 'focus');
        const titleFocuses = (): number =>
            focused.mock.contexts.filter((node) => node instanceof HTMLHeadingElement).length;
        await setup();
        await timeThenFinish();
        await openSection();
        await press(/^Cancel /);
        const afterCancel = titleFocuses();
        act(() => {
            vi.advanceTimersByTime(DONE_SETTLE_MS);
        });
        await press(/^Cook it again/u);

        expect(screen.queryByRole('heading', { name: /steps? done/iu })).toBeNull();
        expect(titleFocuses()).toBe(afterCancel);
        expect(document.activeElement?.id).toBe(COOKING_STEP_FOCUS_ID);

        await goToRoast();
        await press(/^Next step, step 3/u);
        await press(/^Finish/u);

        // The cancelled timer is let go, so Finish asks nothing now.
        expect(titleFocuses()).toBe(afterCancel + 1);
        expect(document.activeElement).toBe(title());
        focused.mockRestore();
    });
});
