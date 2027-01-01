import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RecipeStatus } from '@kitchensink/recipe-core';

import { makeCookingWrapper } from '../__fixtures__/makeCookingWrapper.js';
import { settle } from '../__fixtures__/settleKept.js';
import { makeCookingRecipe } from '../__fixtures__/makeCookingRecipe.js';
import type { CookingRecipe } from '../cookingViewProps.js';
import { DONE_SETTLE_MS } from '../doneSettle.js';
import { useCookingSessionScreen } from '../useCookingSessionScreen.js';

/**
 * The session screen's shared model, over the real cooking-core reducers (through `useCookingSession`), the real copy and
 * the real step view model. Only the keep-awake hooks are wrapped in spies over their real implementations, so the hold
 * can be observed: the seam is spied on, never replaced.
 */
const keepAwake = vi.hoisted((): { available: boolean; calls: boolean[] } => ({ available: false, calls: [] }));

vi.mock('@commise/ui/keep-awake', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@commise/ui/keep-awake')>();

    return {
        ...actual,
        useKeepAwake: (on: boolean) => {
            keepAwake.calls.push(on);
            actual.useKeepAwake(on);
        },
        useKeepAwakeAvailable: () => keepAwake.available,
    };
});

const recipeOf = (instructions: readonly string[]): CookingRecipe =>
    makeCookingRecipe({
        id: 'r1',
        title: 'Weeknight roast',
        status: RecipeStatus.PUBLISHED,
        steps: instructions.map((instruction, index) => ({ stepNumber: index + 1, instruction })),
    });

const SIX = recipeOf(['Heat the oil. Add the onion.', 'Add the butter.', 'Roast.', 'Rest.', 'Carve.', 'Serve.']);

const mount = async (recipe = SIX, onLeave = vi.fn()) => {
    const view = renderHook(() => useCookingSessionScreen({ recipe, onLeave }), {
        wrapper: makeCookingWrapper().Wrapper,
    });
    await act(async () => {});
    await settle();

    return { onLeave, ...view };
};

const forwardTimes = async (result: { current: { goForward: () => void } }, times: number) => {
    for (let move = 0; move < times; move++) {
        await settle(() => {
            result.current.goForward();
        });
    }
};

beforeEach(() => {
    keepAwake.available = false;
    keepAwake.calls = [];
});

afterEach(() => vi.useRealTimers());

describe('useCookingSessionScreen: a step', () => {
    it('opens on step 1 with the place, the forward name, no move yet and no Done', async () => {
        const { result } = await mount();

        expect(result.current.place).toBe('Step 1 of 6');
        expect(result.current.nav.back.a11yName).toBe('Back to the recipe');
        expect(result.current.nav.forward.a11yName).toBe('Next step, step 2');
        expect(result.current.moves).toBe(0);
        expect(result.current.hasPrevious).toBe(false);
        expect(result.current.hasNext).toBe(true);
        expect(result.current.done).toBeNull();
    });

    it('moves forward, counts the move, and announces the place with the focus line', async () => {
        const { result } = await mount();

        await settle(() => {
            result.current.goForward();
        });

        expect(result.current.place).toBe('Step 2 of 6');
        expect(result.current.moves).toBe(1);
        expect(result.current.hasPrevious).toBe(true);
        expect(result.current.nav.back.a11yName).toBe('Back to step 1');
        expect(result.current.announcement).toBe('Step 2 of 6. Add the butter.');
    });

    it('goes back a step and counts the move', async () => {
        const { result } = await mount();
        await forwardTimes(result, 2);

        await settle(() => {
            result.current.goBack();
        });

        expect(result.current.place).toBe('Step 2 of 6');
        expect(result.current.moves).toBe(3);
    });

    it('leaves through onLeave on step 1 and moves nothing', async () => {
        const { result, onLeave } = await mount();

        await settle(() => {
            result.current.goBack();
        });

        expect(onLeave).toHaveBeenCalledTimes(1);
        expect(result.current.place).toBe('Step 1 of 6');
        expect(result.current.moves).toBe(0);
    });

    it('hands the foot a preview of the next step while a line is unticked, and none on the last step', async () => {
        const { result } = await mount();

        expect(result.current.preview?.overline).toBe('Next · step 2');
        expect(result.current.preview?.line).toBe('Add the butter.');

        await forwardTimes(result, 5);

        expect(result.current.hasNext).toBe(false);
        expect(result.current.preview).toBeUndefined();
    });
});

describe('useCookingSessionScreen: Done', () => {
    it('titles Done "All 6 steps done" for six steps and "All done" for one', async () => {
        const six = await mount();
        await forwardTimes(six.result, 6);
        expect(six.result.current.done?.title).toBe('All 6 steps done');

        const one = await mount(recipeOf(['Simmer the soup.']));
        await forwardTimes(one.result, 1);
        expect(one.result.current.done?.title).toBe('All done');
    });

    it('names the recipe in the enjoy line and says the screen can turn off only where it was kept on', async () => {
        keepAwake.available = true;
        const kept = await mount();
        await forwardTimes(kept.result, 6);
        expect(kept.result.current.done?.enjoy).toBe('Weeknight roast. Enjoy it.');
        expect(kept.result.current.done?.screenNote).toBe('The screen can turn off again.');

        keepAwake.available = false;
        const unkept = await mount();
        await forwardTimes(unkept.result, 6);
        expect(unkept.result.current.done?.screenNote).toBeUndefined();
    });

    it('returns to the recipe with the first action and starts over with the second', async () => {
        vi.useFakeTimers();
        const { result, onLeave } = await mount();
        await forwardTimes(result, 6);
        await settle(() => {
            vi.advanceTimersByTime(DONE_SETTLE_MS);
        });

        await settle(() => result.current.done?.backToRecipe.onPress());
        expect(onLeave).toHaveBeenCalledTimes(1);

        await settle(() => result.current.done?.cookAgain.onPress());
        expect(result.current.done).toBeNull();
        expect(result.current.place).toBe('Step 1 of 6');
    });
});

/** S24 and D15: Done ignores a press for 400 ms, so the tap on Finish cannot also choose an action. */
describe('useCookingSessionScreen: the Done settle window', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    const reachDone = async () => {
        const mounted = await mount();
        await forwardTimes(mounted.result, 6);

        return mounted;
    };

    it('ignores Cook it again at 100 ms, and starts over at 500 ms', async () => {
        const { result } = await reachDone();

        await settle(() => {
            vi.advanceTimersByTime(100);
        });
        await settle(() => result.current.done?.cookAgain.onPress());
        expect(result.current.done).not.toBeNull();

        await settle(() => {
            vi.advanceTimersByTime(400);
        });
        await settle(() => result.current.done?.cookAgain.onPress());
        expect(result.current.done).toBeNull();
        expect(result.current.place).toMatch(/^Step\s1\sof\s6$/u);
    });

    it('ignores Back to the recipe at 100 ms, and leaves once at 500 ms', async () => {
        const { result, onLeave } = await reachDone();

        await settle(() => {
            vi.advanceTimersByTime(100);
        });
        await settle(() => result.current.done?.backToRecipe.onPress());
        expect(onLeave).not.toHaveBeenCalled();

        await settle(() => {
            vi.advanceTimersByTime(400);
        });
        await settle(() => result.current.done?.backToRecipe.onPress());
        expect(onLeave).toHaveBeenCalledTimes(1);
    });

    it('waits again after Cook it again and a second Finish', async () => {
        const { result } = await reachDone();
        await settle(() => {
            vi.advanceTimersByTime(500);
        });
        await settle(() => result.current.done?.cookAgain.onPress());
        await forwardTimes(result, 6);

        await settle(() => {
            vi.advanceTimersByTime(100);
        });
        await settle(() => result.current.done?.cookAgain.onPress());

        expect(result.current.done).not.toBeNull();
    });

    it('never makes a step wait: Next works at once', async () => {
        const { result } = await mount();

        await settle(() => {
            result.current.goForward();
        });

        expect(result.current.place).toMatch(/^Step\s2\sof\s6$/u);
    });
});

describe('useCookingSessionScreen: the screen-on hold', () => {
    it('holds while cooking and lets go on Done, through the session status', async () => {
        const { result } = await mount();
        expect(keepAwake.calls.at(-1)).toBe(true);

        await forwardTimes(result, 6);

        expect(keepAwake.calls.at(-1)).toBe(false);
    });
});

describe('useCookingSessionScreen: what the live region says', () => {
    it('keeps the words of the last move when a line is ticked: a tick is not a move', async () => {
        const { result } = await mount();
        await settle(() => {
            result.current.goForward();
        });
        const spoken = result.current.announcement;
        expect(spoken).toBe('Step 2 of 6. Add the butter.');

        await settle(() => result.current.step.focus?.onToggle());

        expect(result.current.step.ticked?.summary).toBe('You ticked 1 line');
        expect(result.current.announcement).toBe(spoken);
        expect(result.current.moves).toBe(1);
    });

    it('says only the place when every line of the step is ticked', async () => {
        const { result } = await mount();
        await settle(() => {
            result.current.goForward();
        });
        await settle(() => result.current.step.focus?.onToggle());
        await settle(() => {
            result.current.goForward();
        });

        await settle(() => {
            result.current.goBack();
        });

        expect(result.current.place).toBe('Step 2 of 6');
        expect(result.current.announcement).toBe('Step 2 of 6.');
    });

    it('counts Cook again as a move and announces step 1 like a Next does', async () => {
        vi.useFakeTimers();
        const { result } = await mount();
        await forwardTimes(result, 6);
        await settle(() => {
            vi.advanceTimersByTime(DONE_SETTLE_MS);
        });
        expect(result.current.moves).toBe(6);

        await settle(() => result.current.done?.cookAgain.onPress());

        expect(result.current.moves).toBe(7);
        expect(result.current.announcement).toBe('Step 1 of 6. Heat the oil.');
    });
});

describe('useCookingSessionScreen: Show closes on every move', () => {
    const openShowOnStepTwo = async () => {
        const mounted = await mount();
        await settle(() => {
            mounted.result.current.goForward();
        });
        await settle(() => mounted.result.current.step.focus?.onToggle());
        await settle(() => mounted.result.current.step.ticked?.show.onPress());
        expect(mounted.result.current.step.ticked?.expanded).toBe(true);

        return mounted;
    };

    it('closes Show when the cook goes on and comes back to the same step', async () => {
        const { result } = await openShowOnStepTwo();

        await settle(() => {
            result.current.goForward();
        });
        await settle(() => {
            result.current.goBack();
        });

        expect(result.current.place).toBe('Step 2 of 6');
        expect(result.current.step.ticked?.expanded).toBe(false);
    });

    it('closes Show on the step the cook leaves backwards too', async () => {
        const { result } = await openShowOnStepTwo();

        await settle(() => {
            result.current.goBack();
        });
        await settle(() => {
            result.current.goForward();
        });

        expect(result.current.step.ticked?.expanded).toBe(false);
    });
});
