import { RecipeStatus } from '@kitchensink/recipe-core';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeCookingRecipe } from '../__fixtures__/makeCookingRecipe.js';
import { makeCookingWrapper } from '../__fixtures__/makeCookingWrapper.js';
import { CookingScreen } from '../CookingScreen.js';
import { DONE_SETTLE_MS } from '../doneSettle.js';

/**
 * The timer dock on the web cooking screen: the offer under a step that has a length, the row it starts, the controls
 * that keep and move the cook's place, and what is left after Cancel and Stop. Real store, real snackbar, real copy.
 * Mutation lens: an offer that shows under a step with no length, a Start that does not move focus to Pause, a Cancel
 * that moves focus to Undo or leaves it on a gone control, and a ring that does not put Stop under the cook's focus
 * each fail a row here.
 */
const MINUTE = 60_000;
const STEPS = [
    { stepNumber: 1, instruction: 'Chop the onion.' },
    { stepNumber: 2, instruction: 'Roast for 20 min.', timerSeconds: 1200 },
    { stepNumber: 3, instruction: 'Serve.' },
];

function setup() {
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

    return { store, container };
}

const press = (name: string | RegExp): void => {
    fireEvent.click(screen.getByRole('button', { name }));
};

const goToRoast = (): void => {
    press(/^Next step, step 2/u);
};

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});

afterEach(() => {
    vi.useRealTimers();
});

describe('CookingScreen: the timer dock', () => {
    it('draws no dock frame while no timer is live', () => {
        const { container } = setup();
        const dockFrame = '.flex.flex-col.gap-2.px-4';

        expect(container.querySelector(dockFrame)).toBeNull();

        goToRoast();
        press('Time 20 min');

        expect(container.querySelector(dockFrame)).not.toBeNull();
    });

    it('offers no timer on a step with no length', () => {
        setup();

        expect(screen.queryByRole('button', { name: /^Time / })).toBeNull();
    });

    it('offers the step length, starts it on a press, and puts focus on its Pause control', () => {
        setup();
        goToRoast();

        press('Time 20 min');

        const pause = screen.getByRole('button', { name: /^Pause / });

        expect(document.activeElement).toBe(pause);
        expect(screen.queryByRole('button', { name: /^Time / })).toBeNull();
    });

    it('keeps the cook’s place when Pause becomes Resume', () => {
        setup();
        goToRoast();
        press('Time 20 min');
        press(/^Pause /);

        expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Resume / }));
    });

    it('Cancel says so with Undo, returns the offer, and puts focus on the offer, never on Undo', () => {
        setup();
        goToRoast();
        press('Time 20 min');
        press(/^Cancel /);

        expect(screen.getByText(/timer cancelled/)).toBeTruthy();
        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Time 20 min' }));
        expect(document.activeElement).not.toBe(screen.getByRole('button', { name: 'Undo' }));
    });

    it('Undo brings the timer back with focus on its primary control', () => {
        setup();
        goToRoast();
        press('Time 20 min');
        press(/^Cancel /);
        press('Undo');

        expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Pause / }));
    });

    it('a ring opens the alarm, and Stop alarm takes the timer away', () => {
        const { store } = setup();
        const disconnect = store.connect();
        goToRoast();
        press('Time 20 min');
        act(() => {
            vi.advanceTimersByTime(21 * MINUTE);
        });

        // The ring opens the alarm dialog, which holds the Stop that takes the timer away (the dock row sits behind it).
        expect(screen.getByRole('alertdialog')).toBeTruthy();
        expect(screen.getByText('Done')).toBeTruthy();

        press(/^Stop alarm/);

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

    const start = () => {
        const { store } = setup();
        const disconnect = store.connect();
        goToRoast();
        press('Time 20 min');

        return disconnect;
    };

    it('puts focus on Stop alarm when the timer ends while its Pause holds focus', () => {
        const disconnect = start();

        expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Pause / }));

        ring();

        expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Stop alarm/ }));
        disconnect();
    });

    it('puts focus on Stop alarm when the timer ends while its Cancel holds focus', () => {
        const disconnect = start();
        act(() => {
            screen.getByRole('button', { name: /^Cancel / }).focus();
        });

        ring();

        expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Stop alarm/ }));
        disconnect();
    });

    it('after Cancel, Undo and a ring, the alarm takes focus whatever the cook had focused', () => {
        const disconnect = start();
        act(() => {
            screen.getByRole('button', { name: /^Cancel / }).focus();
        });
        press(/^Cancel /);
        press('Undo');
        act(() => {
            screen.getByRole('button', { name: /^Back/ }).focus();
        });

        ring();

        expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Stop alarm/ }));
        disconnect();
    });

    it('puts focus on Stop alarm even when focus was on another control', () => {
        const disconnect = start();
        act(() => {
            screen.getByRole('button', { name: /^Back/ }).focus();
        });

        ring();

        expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Stop alarm/ }));
        disconnect();
    });
});

describe('CookingScreen: Stop on a step', () => {
    it('leaves the focus ring on the offer, not on the page', () => {
        const { store } = setup();
        const disconnect = store.connect();
        goToRoast();
        press('Time 20 min');
        act(() => {
            vi.advanceTimersByTime(21 * MINUTE);
        });
        act(() => {
            screen.getByRole('button', { name: /^Stop alarm/ }).focus();
        });

        press(/^Stop alarm/);
        // Radix hands focus back one timer tick after the dialog unmounts.
        act(() => {
            vi.advanceTimersByTime(1);
        });

        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Time 20 min' }));
        disconnect();
    });
});

describe('CookingScreen: focus on Done', () => {
    /** Starts the Roast timer and finishes the recipe, so Done shows with the timer's row in the dock. */
    const timeThenFinish = (): void => {
        goToRoast();
        press('Time 20 min');
        press(/^Next step, step 3/u);
        press(/^Finish/u);
    };

    const title = () => screen.getByRole('heading', { name: /steps? done/iu });

    it('puts focus on the title when Cancel takes the last row away on Done', () => {
        setup();
        timeThenFinish();
        screen.getByRole('button', { name: /^Cancel / }).focus();

        press(/^Cancel /);

        expect(document.activeElement).toBe(title());
    });

    it('puts focus on the title when Stop takes the last row away on Done', () => {
        const { store } = setup();
        const disconnect = store.connect();
        timeThenFinish();
        act(() => {
            vi.advanceTimersByTime(21 * MINUTE);
        });
        screen.getByRole('button', { name: /^Stop alarm/ }).focus();

        press(/^Stop alarm/);
        act(() => {
            vi.advanceTimersByTime(1);
        });

        expect(document.activeElement).toBe(title());
        disconnect();
    });

    it('leaves no request behind: after Cook again step 1 holds focus as it does, and a second Done takes it once', () => {
        const focused = vi.spyOn(HTMLElement.prototype, 'focus');
        const titleFocuses = (): number =>
            focused.mock.contexts.filter((node) => node instanceof HTMLHeadingElement).length;
        setup();
        timeThenFinish();
        press(/^Cancel /);
        const afterCancel = titleFocuses();
        act(() => {
            vi.advanceTimersByTime(DONE_SETTLE_MS);
        });
        press(/^Cook it again/u);

        expect(screen.queryByRole('heading', { name: /steps? done/iu })).toBeNull();
        expect(titleFocuses()).toBe(afterCancel);
        expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Next step, step 2/u }));

        goToRoast();
        press(/^Next step, step 3/u);
        press(/^Finish/u);

        expect(titleFocuses()).toBe(afterCancel + 1);
        expect(document.activeElement).toBe(title());
        focused.mockRestore();
    });
});
