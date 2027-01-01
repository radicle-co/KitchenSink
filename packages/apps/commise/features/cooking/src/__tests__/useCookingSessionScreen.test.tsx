import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { stepDigestsOf } from '@kitchensink/cooking-core';
import { RecipeStatus } from '@kitchensink/recipe-core';

import { makeCookingWrapper } from '../__fixtures__/makeCookingWrapper.js';
import { settle } from '../__fixtures__/settleKept.js';
import { makeCookingRecipe } from '../__fixtures__/makeCookingRecipe.js';
import type { CookingRecipe } from '../cookingViewProps.js';
import { DONE_SETTLE_MS } from '../doneSettle.js';
import { createTimerStore } from '../timer/timerStore.js';
import { useCookingSessionScreen } from '../useCookingSessionScreen.js';

/**
 * The session screen's shared model, over the real cooking-core reducers (through `useCookingSession`) and the real copy.
 * Only the keep-awake hooks are wrapped in spies over their real implementations, so the hold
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
        expect(result.current.actions.quiet.accessibilityLabel).toBe('Back to the recipe');
        expect(result.current.actions.primary.accessibilityLabel).toBe('Next step, step 2');
        expect(result.current.moves).toBe(0);
        expect(result.current.hasPrevious).toBe(false);
        expect(result.current.hasNext).toBe(true);
        expect(result.current.done).toBeNull();
    });

    it('moves forward, counts the move, and names Back for the step left', async () => {
        const { result } = await mount();

        await settle(() => {
            result.current.goForward();
        });

        expect(result.current.place).toBe('Step 2 of 6');
        expect(result.current.moves).toBe(1);
        expect(result.current.hasPrevious).toBe(true);
        expect(result.current.actions.quiet.accessibilityLabel).toBe('Back to step 1');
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

    it('has no next step on the last step', async () => {
        const { result } = await mount();

        await forwardTimes(result, 5);

        expect(result.current.hasNext).toBe(false);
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

    it('says the screen waits for the last timer when two or more hold it', async () => {
        keepAwake.available = true;
        const store = createTimerStore();
        store.start({
            recipeId: 'r1',
            stepIndex: 0,
            stepDigest: stepDigestsOf(SIX.steps)[0],
            label: undefined,
            origin: { kind: 'offer', lineIndex: 0 },
            durationMs: 60_000,
        });
        const holding = store.getSnapshot().timers.flatMap((timer) => [timer, { ...timer, id: 'second' }]);
        const { result } = renderHook(() => useCookingSessionScreen({ recipe: SIX, onLeave: vi.fn(), holding }), {
            wrapper: makeCookingWrapper(store).Wrapper,
        });
        await act(async () => {
            await Promise.resolve();
        });
        await settle();
        await forwardTimes(result, 6);

        expect(result.current.done?.screenNote).toBe('The screen stays on until your last timer ends.');
    });

    it('returns to the recipe with the first action and starts over with the second', async () => {
        vi.useFakeTimers();
        const { result, onLeave } = await mount();
        await forwardTimes(result, 6);
        await settle(() => {
            vi.advanceTimersByTime(DONE_SETTLE_MS);
        });

        await settle(() => result.current.done?.actions.primary.onPress());
        expect(onLeave).toHaveBeenCalledTimes(1);

        await settle(() => result.current.done?.actions.quiet.onPress());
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

    it('draws Cook it again with no glyph, as the approved end page does (D202)', async () => {
        const { result } = await reachDone();

        expect(result.current.done?.actions.quiet.icon).toBeUndefined();
    });

    it('ignores Cook it again at 100 ms, and starts over at 500 ms', async () => {
        const { result } = await reachDone();

        await settle(() => {
            vi.advanceTimersByTime(100);
        });
        await settle(() => result.current.done?.actions.quiet.onPress());
        expect(result.current.done).not.toBeNull();

        await settle(() => {
            vi.advanceTimersByTime(400);
        });
        await settle(() => result.current.done?.actions.quiet.onPress());
        expect(result.current.done).toBeNull();
        expect(result.current.place).toMatch(/^Step\s1\sof\s6$/u);
    });

    it('ignores Back to the recipe at 100 ms, and leaves once at 500 ms', async () => {
        const { result, onLeave } = await reachDone();

        await settle(() => {
            vi.advanceTimersByTime(100);
        });
        await settle(() => result.current.done?.actions.primary.onPress());
        expect(onLeave).not.toHaveBeenCalled();

        await settle(() => {
            vi.advanceTimersByTime(400);
        });
        await settle(() => result.current.done?.actions.primary.onPress());
        expect(onLeave).toHaveBeenCalledTimes(1);
    });

    it('waits again after Cook it again and a second Finish', async () => {
        const { result } = await reachDone();
        await settle(() => {
            vi.advanceTimersByTime(500);
        });
        await settle(() => result.current.done?.actions.quiet.onPress());
        await forwardTimes(result, 6);

        await settle(() => {
            vi.advanceTimersByTime(100);
        });
        await settle(() => result.current.done?.actions.quiet.onPress());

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

describe('useCookingSessionScreen: what counts as a move', () => {
    it('counts no move for a tick', async () => {
        const { result } = await mount();
        await settle(() => {
            result.current.goForward();
        });

        await settle(() => result.current.session.toggleLine(0));

        expect(result.current.session.isTicked(0)).toBe(true);
        expect(result.current.moves).toBe(1);
    });

    it('counts Cook it again as a move', async () => {
        vi.useFakeTimers();
        const { result } = await mount();
        await forwardTimes(result, 6);
        await settle(() => {
            vi.advanceTimersByTime(DONE_SETTLE_MS);
        });
        expect(result.current.moves).toBe(6);

        await settle(() => result.current.done?.actions.quiet.onPress());

        expect(result.current.moves).toBe(7);
    });
});

describe('useCookingSessionScreen: timers follow an edited recipe (R47, R56)', () => {
    it('moves a timer to where its step now stands', async () => {
        const store = createTimerStore();
        const edited = recipeOf(['Preheat the oven.', 'Heat the oil. Add the onion.', 'Add the butter.']);

        store.start({
            recipeId: 'r1',
            stepIndex: 0,
            stepDigest: stepDigestsOf(SIX.steps)[0],
            label: undefined,
            origin: { kind: 'offer', lineIndex: 0 },
            durationMs: 60_000,
        });
        renderHook(() => useCookingSessionScreen({ recipe: edited, onLeave: vi.fn() }), {
            wrapper: makeCookingWrapper(store).Wrapper,
        });
        await act(async () => {
            await Promise.resolve();
        });
        await settle();

        expect(store.getSnapshot().timers).toMatchObject([{ stepIndex: 1, origin: { kind: 'offer', lineIndex: 0 } }]);
    });
});
