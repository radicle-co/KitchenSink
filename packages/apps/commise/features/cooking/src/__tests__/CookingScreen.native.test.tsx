/**
 * The native cooking screen: the orchestration over the real cooking-core reducers
 * (through `useCookingSession`), the real copy (`cookingMessages` through `cookingCopy`) and the real loading clock.
 * Three seams are doubled: the keep-awake hooks (the real hold is spied on, and whether the device can hold the screen is
 * set by the test), the window (its size and text scale feed the under-360 and short-screen rules), and the
 * screen-reader focus event, which react-native-web does not implement.
 *
 * It mirrors the web screen's suite case for case, minus the web's arrow keys, plus native's own rules: the under-360
 * layout read once from the window, the body that scrolls between a pinned top bar and nav
 * at the largest text, screen-reader focus on Done's title, and the rule that the focus-line face and the large-title
 * face never share a screen.
 */
import { render } from '@commise/ui/testing/tamagui';
import { KeptSessionContext } from '@commise/features-recipes/session';
import { RecipeStatus } from '@kitchensink/recipe-core';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AccessibilityInfo } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { commonMessages } from '@commise/features-core/common';

import { settle } from '../__fixtures__/settleKept.js';
import { makeKeptStore } from '../__fixtures__/makeKeptStore.js';
import { makeKeptTicks } from '../__fixtures__/makeKeptTicks.js';
import { makeCookingRecipe } from '../__fixtures__/makeCookingRecipe.js';
import { makeCookingWrapper } from '../__fixtures__/makeCookingWrapper.native.js';
import { CookingScreen } from '../CookingScreen.native.js';
import { cookingMessages } from '../messages.js';
import type { TimerStore } from '../timer/timerStore.js';
import { DONE_SETTLE_MS } from '../doneSettle.js';
import type { CookingScreenProps, CookingScreenRead } from '../cookingViewProps.js';
import { installHardwareBackHandler } from '@commise/ui/testing/hardware-back';

const user = userEvent.setup({ delay: null });

const keepAwake = vi.hoisted((): { available: boolean; calls: boolean[] } => ({ available: false, calls: [] }));
const viewport = vi.hoisted(() => ({ width: 390, height: 844, fontScale: 1 }));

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

// The window width the screen reads for the under-360 rule; react-native-web does not implement the focus event.
vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        useWindowDimensions: () => ({
            ...actual.useWindowDimensions(),
            width: viewport.width,
            height: viewport.height,
            fontScale: viewport.fontScale,
        }),
        AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: vi.fn() },
    };
});

// The ingredients list reads the cook marks the app root provides, so every render here sits in the same provider.
const { Wrapper: Marks } = makeCookingWrapper();

const TITLE = 'Weeknight roast';

/** Six steps with text and one blank one: a blank step is not a step for the cook, so it is not counted. */
const STEPS = [
    { stepNumber: 1, instruction: 'Heat 1.5 tbsp. oil. Add the onion and cook 5 min.' },
    { stepNumber: 2, instruction: 'Add 2 tbsp. butter. Stir well. Season.' },
    { stepNumber: 3, instruction: '   ' },
    { stepNumber: 4, instruction: 'Roast for 40 min.' },
    { stepNumber: 5, instruction: 'Rest the meat.' },
    { stepNumber: 6, instruction: 'Carve.' },
    { stepNumber: 7, instruction: 'Serve.' },
];

const ready = (over: Partial<Extract<CookingScreenRead, { kind: 'ready' }>> = {}): CookingScreenRead => ({
    kind: 'ready',
    recipe: makeCookingRecipe({ id: 'r1', title: TITLE, status: RecipeStatus.PUBLISHED, steps: STEPS }),
    viewerIsOwner: true,
    ...over,
});

async function setup(read: CookingScreenRead = ready()) {
    const props: CookingScreenProps = { read, recipeId: 'r1', onLeave: vi.fn(), onEdit: vi.fn(), onHome: vi.fn() };
    const view = render(<CookingScreen {...props} />, { wrapper: Marks });
    await settle();
    await settle();

    return { ...props, ...view };
}

const nav = () => within(screen.getByRole('navigation'));
// Controls are found by name, never by position: the names are what a cook hears.
const forward = () => nav().getByRole('button', { name: /^(Next step, step|Start step|Finish)/u });
const back = () => nav().getByRole('button', { name: /^Back to /u });
/** An element's words without the break marks the native fit adds. */
const plain = (element: Element): string => element.textContent.replaceAll('\u00ad', '');
/** The words of each node the screen reader was sent to. */
const spoken = (): string[] =>
    vi
        .mocked(AccessibilityInfo.sendAccessibilityEvent)
        .mock.calls.map(([node]) => (node instanceof HTMLElement ? plain(node) : ''));

/** The scroll view an element stands in. */
function scrollerOf(element: HTMLElement): HTMLElement {
    for (let parent = element.parentElement; parent !== null; parent = parent.parentElement) {
        if (['auto', 'scroll'].includes(getComputedStyle(parent).overflowY)) {
            return parent;
        }
    }

    throw new Error('no scroller above the element');
}

const press = async (name: string | RegExp) => {
    await user.click(screen.getByRole('button', { name }));
    await settle();
};

const tick = (text: string) => user.click(screen.getByRole('checkbox', { name: text }));
const isDisabled = (button: HTMLElement) => button.getAttribute('aria-disabled') === 'true';

// A Tamagui dev warning shows as a toast on a debug Android build and hides controls, so any `[tamagui]` warning fails.
const warn = vi.spyOn(console, 'warn');

beforeEach(() => {
    warn.mockClear();
    keepAwake.available = false;
    keepAwake.calls = [];
    viewport.width = 390;
    viewport.height = 844;
    viewport.fontScale = 1;
    vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mockClear();
});

afterEach(() => {
    expect(warn.mock.calls.filter(([message]) => String(message).includes('[tamagui]'))).toEqual([]);
    cleanup();
    vi.useRealTimers();
});

describe('CookingScreen (native): loading', () => {
    // The clock runs on as well as being advanced by hand, because the user's own waits would hang on a frozen one.
    beforeEach(() => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
    });

    it('shows no skeleton before 300 ms, then the skeleton, then the label after 1 s', async () => {
        await setup({ kind: 'pending', retry: vi.fn() });

        expect(screen.queryByTestId('cooking-loading-skeleton')).toBeNull();

        act(() => {
            vi.advanceTimersByTime(300);
        });
        expect(screen.getByTestId('cooking-loading-skeleton')).toBeTruthy();
        expect(screen.queryByText('Opening the recipe…')).toBeNull();

        act(() => {
            vi.advanceTimersByTime(700);
        });
        expect(screen.getByText('Opening the recipe…')).toBeTruthy();
    });

    it('is busy, with the place muted, Back and Next drawn disabled, and Exit live', async () => {
        const { onLeave } = await setup({ kind: 'pending', retry: vi.fn() });

        expect(screen.getByRole('main').getAttribute('aria-busy')).toBe('true');
        expect(screen.getByText('Step –')).toBeTruthy();
        expect(isDisabled(nav().getByRole('button', { name: 'Back' }))).toBe(true);
        expect(isDisabled(nav().getByRole('button', { name: 'Next step' }))).toBe(true);

        await press('Exit cooking mode');
        expect(onLeave).toHaveBeenCalledTimes(1);
    });

    it('offers Try again after 10 s, and it reads again', async () => {
        const retry = vi.fn();
        await setup({ kind: 'pending', retry });

        act(() => {
            vi.advanceTimersByTime(10_000);
        });
        await press('Try again');

        expect(screen.getByRole('alert').textContent).toBe('We couldn’t open this recipe');
        expect(retry).toHaveBeenCalledTimes(1);
    });
});

describe('CookingScreen (native): load error', () => {
    it('alerts with the online body, Try again and a way back', async () => {
        const retry = vi.fn();
        const { onLeave } = await setup({ kind: 'failed', offline: false, retry });

        expect(screen.getByRole('alert').textContent).toBe('We couldn’t open this recipe');
        expect(screen.getByText('Check your connection, then try again.')).toBeTruthy();

        await press('Try again');
        expect(retry).toHaveBeenCalledTimes(1);
        await press('Back to the recipe');
        expect(onLeave).toHaveBeenCalledTimes(1);
    });

    it('says the offline body when the device is offline', async () => {
        await setup({ kind: 'failed', offline: true, retry: vi.fn() });

        expect(screen.getByText('You’re offline, and this recipe isn’t saved on this device yet.')).toBeTruthy();
    });
});

describe('CookingScreen (native): no steps', () => {
    const blank = makeCookingRecipe({
        id: 'r1',
        title: TITLE,
        status: RecipeStatus.PUBLISHED,
        steps: [{ stepNumber: 1, instruction: '  ' }],
    });

    it('offers its owner Edit recipe', async () => {
        const { onEdit } = await setup(ready({ recipe: blank, viewerIsOwner: true }));

        expect(screen.getByRole('alert').textContent).toBe('This recipe has no steps yet');
        expect(screen.getByText(/Add some to cook from it here\./u)).toBeTruthy();
        await press('Edit recipe');
        expect(onEdit).toHaveBeenCalledTimes(1);
    });

    it('tells another cook its cook has added none, with no Edit recipe', async () => {
        await setup(ready({ recipe: blank, viewerIsOwner: false }));

        expect(screen.getByText('Its cook hasn’t added any steps.')).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Edit recipe' })).toBeNull();
        expect(screen.getByRole('button', { name: 'Back to the recipe' })).toBeTruthy();
    });
});

describe('CookingScreen (native): recipe gone', () => {
    it('says the title and Go to Home, and never why', async () => {
        const { onHome, container } = await setup({ kind: 'gone' });

        expect(screen.getByRole('alert').textContent).toBe(commonMessages.en.recipeUnavailable);
        expect(container.textContent).toBe(`${commonMessages.en.recipeUnavailable}${cookingMessages.en.gone.home}`);
        await press('Go to Home');
        expect(onHome).toHaveBeenCalledTimes(1);
    });
});

describe('CookingScreen (native): where a cook link goes', () => {
    const draft = makeCookingRecipe({ id: 'r1', title: TITLE, status: RecipeStatus.DRAFT, steps: STEPS });

    it('sends the owner of a draft to the editor, painting only the loading frame, never the recipe', async () => {
        const { onEdit, container } = await setup(ready({ recipe: draft, viewerIsOwner: true }));

        expect(onEdit).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('main').getAttribute('aria-busy')).toBe('true');
        expect(container.textContent).not.toContain(TITLE);
        expect(container.textContent).not.toContain('Heat 1.5 tbsp');
        expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    });

    // A redirect has no read to retry, so past 10 s it stays on the label frame and never shows the load error.
    it('keeps a slow draft redirect on the loading label, with no load error', async () => {
        vi.useFakeTimers();
        await setup(ready({ recipe: draft, viewerIsOwner: true }));

        act(() => {
            vi.advanceTimersByTime(10_000);
        });

        expect(screen.getByText('Opening the recipe…')).toBeTruthy();
        expect(screen.queryByRole('alert')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    });

    it('tells another cook a draft is not available, and never why', async () => {
        const { onEdit, container } = await setup(ready({ recipe: draft, viewerIsOwner: false }));

        expect(screen.getByRole('alert').textContent).toBe(commonMessages.en.recipeUnavailable);
        expect(container.textContent).not.toMatch(/draft/iu);
        expect(onEdit).not.toHaveBeenCalled();
    });

    it('cooks another cook’s published recipe', async () => {
        await setup(ready({ viewerIsOwner: false }));

        expect(screen.getByText('Step 1 of 6')).toBeTruthy();
    });
});

describe('CookingScreen (native): a step', () => {
    it('opens on step 1, counting only the steps with text', async () => {
        await setup();

        expect(screen.getByText('Step 1 of 6')).toBeTruthy();
        expect(screen.getByRole('region', { name: 'Step\u00a01 of 6' })).toBeTruthy();
    });

    it('draws every line of the step as its own row, in order', async () => {
        await setup();

        expect(screen.getAllByRole('checkbox').map((box) => box.getAttribute('aria-label'))).toEqual([
            'Heat 1.5 tbsp. oil.',
            'Add the onion and cook 5 min.',
        ]);
    });

    it('names Back for the recipe on step 1, and leaves with it', async () => {
        const { onLeave } = await setup();

        expect(back().getAttribute('aria-label')).toBe('Back to the recipe');
        expect(back().textContent).toContain('Back');
        await user.click(back());
        await settle();
        expect(onLeave).toHaveBeenCalledTimes(1);
    });

    it('names Next by the step it opens, last', async () => {
        await setup();

        expect(forward().getAttribute('aria-label')).toBe('Next step, step 2');
        expect(nav().getAllByRole('button').at(-1)).toBe(forward());
    });

    it('leaves a ticked row in its place, checked', async () => {
        await setup();

        await tick('Heat 1.5 tbsp. oil.');

        expect(screen.getAllByRole('checkbox').map((box) => box.getAttribute('aria-checked'))).toEqual([
            'true',
            'false',
        ]);
    });

    it('keeps Next working with lines unticked (ticking is never required)', async () => {
        await setup();

        await tick('Heat 1.5 tbsp. oil.');
        await user.click(forward());
        await settle();

        expect(screen.getByText('Step 2 of 6')).toBeTruthy();
    });

    it('unticks a ticked row again', async () => {
        await setup();
        await tick('Heat 1.5 tbsp. oil.');

        await tick('Heat 1.5 tbsp. oil.');

        expect(screen.getByRole('checkbox', { name: 'Heat 1.5 tbsp. oil.' }).getAttribute('aria-checked')).toBe(
            'false',
        );
    });

    it('keeps a step’s ticks when the cook goes on and comes back', async () => {
        await setup();

        await tick('Heat 1.5 tbsp. oil.');
        await user.click(forward());
        await settle();
        expect(back().getAttribute('aria-label')).toBe('Back to step 1');
        await user.click(back());
        await settle();

        expect(screen.getByText('Step 1 of 6')).toBeTruthy();
        expect(screen.getByRole('checkbox', { name: 'Heat 1.5 tbsp. oil.' }).getAttribute('aria-checked')).toBe('true');
    });

    it('draws a one-line step as words, with nothing to tick', async () => {
        await setup();
        await user.click(forward());
        await settle();
        await user.click(forward());
        await settle();

        expect(plain(screen.getByRole('region', { name: 'Step\u00a03 of 6' }))).toContain('Roast for 40 min.');
        expect(screen.queryByRole('checkbox')).toBeNull();
    });

    it('makes the last step’s forward Finish', async () => {
        await setup();

        for (let step = 1; step < 6; step++) {
            await user.click(forward());
            await settle();
        }

        expect(screen.getByText('Step 6 of 6')).toBeTruthy();
        expect(forward().textContent).toBe('Finish');
    });

    it('sends the screen reader to the new step’s words after Next step', async () => {
        await setup();

        await user.click(forward());
        await settle();

        expect(spoken().at(-1)).toContain('Add 2 tbsp. butter.');
    });

    it('reads the recipe once: a refetch with edited text changes nothing under the cook', async () => {
        const { rerender, onLeave, onEdit, onHome } = await setup();

        rerender(
            <CookingScreen
                recipeId="r1"
                read={ready({
                    recipe: makeCookingRecipe({
                        id: 'r1',
                        title: TITLE,
                        status: RecipeStatus.PUBLISHED,
                        steps: [{ stepNumber: 1, instruction: 'Something else.' }],
                    }),
                })}
                onLeave={onLeave}
                onEdit={onEdit}
                onHome={onHome}
            />,
        );
        await settle();
        await settle();

        expect(screen.getByText('Step 1 of 6')).toBeTruthy();
        expect(screen.getByRole('checkbox', { name: 'Heat 1.5 tbsp. oil.' })).toBeTruthy();
    });

    it('opens a fresh session when the screen is given another recipe', async () => {
        const { rerender, onLeave, onEdit, onHome } = await setup();
        await user.click(forward());
        await settle();

        rerender(
            <CookingScreen
                recipeId="r2"
                read={ready({
                    recipe: makeCookingRecipe({
                        id: 'r2',
                        title: 'Soup',
                        status: RecipeStatus.PUBLISHED,
                        steps: [{ stepNumber: 1, instruction: 'Simmer the soup.' }],
                    }),
                })}
                onLeave={onLeave}
                onEdit={onEdit}
                onHome={onHome}
            />,
        );
        await settle();
        await settle();

        expect(screen.getByText('Step 1 of 1')).toBeTruthy();
        expect(plain(screen.getByRole('region', { name: 'Step\u00a01 of 1' }))).toContain('Simmer the soup.');
    });

    it('exits to the recipe with Exit', async () => {
        const { onLeave } = await setup();

        await press('Exit cooking mode');

        expect(onLeave).toHaveBeenCalledTimes(1);
    });
});

// The screen reads the window once, because a leaf never reads the device; under 360 the place takes its
// own row and the Back and Next chevrons hide, so the labels keep one line. 360 itself is the wide layout.
// At the largest text the step scrolls; the place, Exit, Back and Next stay pinned.
describe('CookingScreen (native): the step scrolls between a pinned header and dock', () => {
    it('puts the step in the scroller, and Exit and the dock outside it', async () => {
        await setup();

        const body = scrollerOf(screen.getByRole('region', { name: 'Step\u00a01 of 6' }));

        expect(body.contains(screen.getByRole('button', { name: 'Exit cooking mode' }))).toBe(false);
        expect(body.contains(screen.getByRole('navigation'))).toBe(false);
    });
});

/**
 * A finger drag, through react-native-web's own responder system: a touch starts on the step (or on another element the
 * test names), moves, and lifts. Nothing here calls the screen's handlers directly, so a handler that is not wired to an
 * ancestor of the touched element fails these tests.
 */
async function drag(
    from: { readonly x: number; readonly y: number },
    to: { readonly x: number; readonly y: number },
    on: HTMLElement = screen.getByRole('region', { name: /^Step\s/u }),
): Promise<void> {
    const step = on;
    const at = (point: { readonly x: number; readonly y: number }) => ({
        identifier: 0,
        pageX: point.x,
        pageY: point.y,
        clientX: point.x,
        clientY: point.y,
        target: step,
    });

    await settle(() => fireEvent.touchStart(step, { touches: [at(from)], changedTouches: [at(from)], timeStamp: 1 }));
    await settle(() => fireEvent.touchMove(step, { touches: [at(to)], changedTouches: [at(to)], timeStamp: 2 }));
    await settle(() => fireEvent.touchEnd(step, { touches: [], changedTouches: [at(to)], timeStamp: 3 }));
}

const SWIPE_LEFT = { from: { x: 330, y: 300 }, to: { x: 60, y: 310 } } as const;
const SWIPE_RIGHT = { from: { x: 60, y: 300 }, to: { x: 330, y: 310 } } as const;

// A swipe on the step is an extra route between steps, and only between steps.
describe('CookingScreen (native): the step swipe', () => {
    it('moves to the next step on a left swipe and back on a right swipe, and says where it went', async () => {
        await setup();
        await user.click(forward());
        await settle();
        expect(screen.getByText('Step 2 of 6')).toBeTruthy();

        await drag(SWIPE_LEFT.from, SWIPE_LEFT.to);
        expect(screen.getByText('Step 3 of 6')).toBeTruthy();
        expect(spoken().at(-1)).toContain('Roast for 40 min.');

        await drag(SWIPE_RIGHT.from, SWIPE_RIGHT.to);
        expect(screen.getByText('Step 2 of 6')).toBeTruthy();
    });

    it('does not leave cooking mode on a right swipe at step 1', async () => {
        const { onLeave } = await setup();

        await drag(SWIPE_RIGHT.from, SWIPE_RIGHT.to);

        expect(onLeave).not.toHaveBeenCalled();
        expect(screen.getByText('Step 1 of 6')).toBeTruthy();
    });

    it('does not finish on a left swipe at the last step', async () => {
        await setup();

        for (let move = 0; move < 5; move += 1) {
            await user.click(forward());
            await settle();
        }

        expect(screen.getByText('Step 6 of 6')).toBeTruthy();

        await drag(SWIPE_LEFT.from, SWIPE_LEFT.to);

        expect(screen.getByText('Step 6 of 6')).toBeTruthy();
        expect(screen.queryByText('All 6 steps done')).toBeNull();
    });

    // A short step leaves most of the scrolling body empty, and a cook swipes wherever the screen is free.
    it('takes a swipe that starts in the empty body below a short step', async () => {
        await setup();
        await user.click(forward());
        await settle();

        // The ground around the step, which fills the scroller below a short one.
        const ground = screen.getByRole('region', { name: /^Step\s/u }).parentElement ?? undefined;

        await drag(SWIPE_LEFT.from, SWIPE_LEFT.to, ground);

        expect(screen.getByText('Step 3 of 6')).toBeTruthy();
    });

    it('leaves a swipe from the left screen edge to the system', async () => {
        await setup();
        await user.click(forward());
        await settle();

        await drag({ x: 4, y: 300 }, { x: 330, y: 300 });

        expect(screen.getByText('Step 2 of 6')).toBeTruthy();
    });

    it('leaves a swipe from the right screen edge to the system', async () => {
        await setup();
        await user.click(forward());
        await settle();

        await drag({ x: 380, y: 300 }, { x: 110, y: 300 });

        expect(screen.getByText('Step 2 of 6')).toBeTruthy();
    });

    // The system can take a gesture away part way (a call, a notification pull): that is a cancel, never a swipe.
    it('makes no move when the system takes the gesture away', async () => {
        await setup();
        await user.click(forward());
        await settle();
        const step = screen.getByRole('region', { name: /^Step\s/u });
        const at = (x: number) => ({ identifier: 0, pageX: x, pageY: 300, clientX: x, clientY: 300, target: step });

        await settle(() => fireEvent.touchStart(step, { touches: [at(330)], changedTouches: [at(330)], timeStamp: 1 }));
        await settle(() => fireEvent.touchMove(step, { touches: [at(60)], changedTouches: [at(60)], timeStamp: 2 }));
        await settle(() => fireEvent.touchCancel(step, { touches: [], changedTouches: [at(60)], timeStamp: 3 }));

        expect(screen.getByText('Step 2 of 6')).toBeTruthy();
    });
});

/** S24 and D15: Done ignores a press for 400 ms, so the tap on Finish cannot also choose a Done action. */
describe('CookingScreen (native): the Done settle window', () => {
    const toDone = async () => {
        for (let step = 1; step <= 6; step++) {
            await settle(() => fireEvent.click(forward()));
        }
    };

    const after = (ms: number) => {
        act(() => {
            vi.advanceTimersByTime(ms);
        });
    };

    it.each(['Cook it again', 'Back to the recipe'])(
        'ignores %s at 100 ms and at 399 ms, and takes it at 400 ms',
        async (name) => {
            vi.useFakeTimers();
            const { onLeave } = await setup();
            await toDone();
            const acted = () =>
                name === 'Back to the recipe'
                    ? vi.mocked(onLeave).mock.calls.length > 0
                    : screen.queryByRole('heading', { name: 'All 6 steps done' }) === null;

            after(100);
            await settle(() => fireEvent.click(screen.getByRole('button', { name })));
            expect(acted()).toBe(false);

            after(299);
            await settle(() => fireEvent.click(screen.getByRole('button', { name })));
            expect(acted()).toBe(false);

            after(1);
            await settle(() => fireEvent.click(screen.getByRole('button', { name })));
            expect(acted()).toBe(true);
        },
    );

    it.each(['Cook it again', 'Back to the recipe'])('takes %s at 500 ms', async (name) => {
        vi.useFakeTimers();
        const { onLeave } = await setup();
        await toDone();

        after(500);
        await settle(() => fireEvent.click(screen.getByRole('button', { name })));

        expect(
            name === 'Back to the recipe'
                ? vi.mocked(onLeave).mock.calls.length
                : screen.queryByRole('heading', { name: 'All 6 steps done' }),
        ).toBe(name === 'Back to the recipe' ? 1 : null);
    });

    it('waits again when Done comes back after Cook it again', async () => {
        vi.useFakeTimers();
        const { onLeave } = await setup();
        await toDone();
        after(DONE_SETTLE_MS);
        await settle(() => fireEvent.click(screen.getByRole('button', { name: 'Cook it again' })));
        await toDone();

        after(100);
        await settle(() => fireEvent.click(screen.getByRole('button', { name: 'Back to the recipe' })));

        expect(onLeave).not.toHaveBeenCalled();
    });
});

describe('CookingScreen (native): the names a cook hears on the way to Done', () => {
    it('names the forward control Next step on step 5, and Finish on step 6', async () => {
        await setup();

        for (let step = 1; step < 5; step++) {
            await user.click(forward());
            await settle();
        }

        expect(screen.getByRole('button', { name: 'Next step, step 6' })).toBeTruthy();

        await user.click(forward());
        await settle();
        expect(screen.getByRole('button', { name: 'Finish' })).toBeTruthy();
        expect(screen.getByRole('region', { name: 'Step\u00a06 of 6' })).toBeTruthy();
    });

    it('names Next by the step it opens, with the visible words just Next step', async () => {
        await setup();

        expect(screen.getByRole('button', { name: 'Next step, step 2' }).textContent).toBe('Next step');
    });

    it('names Back for the step it returns to, with the visible word just Back', async () => {
        await setup();
        expect(screen.getByRole('button', { name: 'Back to the recipe' }).textContent).toBe('Back');

        await user.click(forward());
        await settle();

        expect(screen.getByRole('button', { name: 'Back to step 1' }).textContent).toBe('Back');
        expect(screen.getByRole('region', { name: 'Step 2 of 6' })).toBeTruthy();
    });

    it('titles Done "All 6 steps done" for six steps and "All done" for one', async () => {
        const { unmount } = await setup();

        for (let step = 1; step <= 6; step++) {
            await user.click(forward());
            await settle();
        }

        expect(screen.getByRole('heading', { level: 1, name: 'All 6 steps done' })).toBeTruthy();
        unmount();

        await setup(
            ready({
                recipe: makeCookingRecipe({
                    id: 'r1',
                    title: TITLE,
                    status: RecipeStatus.PUBLISHED,
                    steps: [{ stepNumber: 1, instruction: 'Simmer the soup.' }],
                }),
            }),
        );
        await user.click(forward());
        await settle();

        expect(screen.getByRole('heading', { level: 1, name: 'All done' })).toBeTruthy();
    });
});

describe('CookingScreen (native): the read wins over the session at the join', () => {
    const rerenderWith = async (view: Awaited<ReturnType<typeof setup>>, read: CookingScreenRead) => {
        view.rerender(
            <CookingScreen
                read={read}
                recipeId="r1"
                onLeave={view.onLeave}
                onEdit={view.onEdit}
                onHome={view.onHome}
            />,
        );
        await settle();
        await settle();
    };

    const finish = async () => {
        for (let step = 1; step <= 6; step++) {
            await user.click(forward());
            await settle();
        }
    };

    it('shows only the busy loading frame, never Done, when the read goes back to pending after Done', async () => {
        const view = await setup();
        await finish();
        expect(screen.getByRole('heading', { level: 1, name: 'All 6 steps done' })).toBeTruthy();

        await rerenderWith(view, { kind: 'pending', retry: vi.fn() });

        expect(screen.getByRole('main').getAttribute('aria-busy')).toBe('true');
        expect(screen.queryByRole('heading', { level: 1, name: 'All 6 steps done' })).toBeNull();
    });

    it('shows no steps, never Done, when the same recipe arrives with every step blank after Done', async () => {
        const view = await setup();
        await finish();

        await rerenderWith(
            view,
            ready({
                recipe: makeCookingRecipe({
                    id: 'r1',
                    title: TITLE,
                    status: RecipeStatus.PUBLISHED,
                    steps: [{ stepNumber: 1, instruction: '  ' }],
                }),
            }),
        );

        expect(screen.getByText(/Add some to cook from it here\./u)).toBeTruthy();
        expect(screen.getByRole('alert').textContent).toBe('This recipe has no steps yet');
        expect(screen.queryByRole('heading', { level: 1, name: 'All 6 steps done' })).toBeNull();
    });
});

// A tick leaves its row in place, so the screen reader stays. A move, and Cook it again, send it to the step's words.
describe('CookingScreen (native): the screen reader', () => {
    it('is not moved on opening, nor by a tick', async () => {
        await setup();

        await tick('Heat 1.5 tbsp. oil.');

        expect(spoken()).toEqual([]);
    });

    it('goes to step 1’s words after Cook it again', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        await setup();

        for (let step = 1; step <= 6; step++) {
            await user.click(forward());
            await settle();
        }

        act(() => {
            vi.advanceTimersByTime(DONE_SETTLE_MS);
        });
        await press('Cook it again');

        expect(spoken().at(-1)).toContain('Heat 1.5 tbsp. oil.');
    });
});

describe('CookingScreen (native): Done', () => {
    const finish = async () => {
        for (let step = 1; step < 6; step++) {
            await user.click(forward());
            await settle();
        }

        await user.click(forward());
        await settle();
    };

    it('says all the steps are done and moves screen-reader focus to the title', async () => {
        await setup();
        await finish();

        const title = screen.getByRole('heading', { name: 'All 6 steps done' });
        expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledWith(title, 'focus');
        expect(screen.getByText(`${TITLE}. Enjoy it.`)).toBeTruthy();
        expect(
            nav()
                .getAllByRole('button')
                .map((button) => button.textContent),
        ).toEqual(['Cook it again', 'Back to the recipe']);
    });

    it('keeps the labelled Exit in the top bar, with no place', async () => {
        const { onLeave } = await setup();
        await finish();

        expect(screen.queryByText(/^Step \d+ of \d+$/u)).toBeNull();
        await press('Exit cooking mode');

        expect(onLeave).toHaveBeenCalledTimes(1);
    });

    it('pins its two actions in the foot, outside the scrolling body', async () => {
        await setup();
        await finish();

        const body = scrollerOf(screen.getByRole('heading', { name: 'All 6 steps done' }));
        expect(body.contains(screen.getByRole('button', { name: 'Back to the recipe' }))).toBe(false);
        expect(body.contains(screen.getByRole('button', { name: 'Cook it again' }))).toBe(false);
    });

    it('holds the screen on while cooking and lets it go on Done', async () => {
        keepAwake.available = true;
        await setup();

        expect(keepAwake.calls.at(-1)).toBe(true);
        await finish();

        expect(keepAwake.calls.at(-1)).toBe(false);
        expect(screen.getByText('The screen can turn off again.')).toBeTruthy();
    });

    it('promises nothing about the screen where it could not be held', async () => {
        keepAwake.available = false;
        await setup();
        await finish();

        expect(screen.queryByText('The screen can turn off again.')).toBeNull();
    });

    it('goes back to the recipe', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        const { onLeave } = await setup();
        await finish();

        act(() => {
            vi.advanceTimersByTime(DONE_SETTLE_MS);
        });
        await press('Back to the recipe');

        expect(onLeave).toHaveBeenCalledTimes(1);
    });

    it('cooks it again from step 1, with every tick cleared', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        await setup();
        await tick('Heat 1.5 tbsp. oil.');
        await finish();

        act(() => {
            vi.advanceTimersByTime(DONE_SETTLE_MS);
        });
        await press('Cook it again');

        expect(screen.getByText('Step 1 of 6')).toBeTruthy();
        expect(screen.getByRole('checkbox', { name: 'Heat 1.5 tbsp. oil.' }).getAttribute('aria-checked')).toBe(
            'false',
        );
        expect(keepAwake.calls.at(-1)).toBe(true);
    });
});

/**
 * Leaving with a timer of this recipe still going: Exit and Back on step 1 say so first, then leave, in every state the
 * screen can be in. A timer of another recipe says nothing. The real store, the real host and the real copy.
 */
describe('CookingScreen: leaving with a timer', () => {
    const RICE = 'Your Rice timer keeps running. It rings only in cooking mode.';

    const startTimer = (store: TimerStore, recipeId: string): void => {
        store.start({
            recipeId,
            stepIndex: 0,
            stepDigest: 's1:0000000d',
            label: { kind: 'typed', text: 'Rice' },
            origin: { kind: 'added' },
            durationMs: 60_000,
        });
    };

    const mount = async (read: CookingScreenRead, timerOf?: string) => {
        const { store, Wrapper } = makeCookingWrapper();

        if (timerOf !== undefined) {
            startTimer(store, timerOf);
        }

        const ways = { onLeave: vi.fn(), onEdit: vi.fn(), onHome: vi.fn() };
        render(<CookingScreen read={read} recipeId="r1" {...ways} />, { wrapper: Wrapper });
        await settle();
        await settle();

        return ways;
    };

    it('says the timer keeps running on Exit, then leaves', async () => {
        const ways = await mount(ready(), 'r1');

        await user.click(screen.getByRole('button', { name: 'Exit cooking mode' }));
        await settle();

        expect(screen.getByText(RICE)).toBeTruthy();
        expect(ways.onLeave).toHaveBeenCalledTimes(1);
    });

    it('says it on Back from step 1, which leaves to the recipe', async () => {
        const ways = await mount(ready(), 'r1');

        await user.click(screen.getByRole('button', { name: 'Back to the recipe' }));
        await settle();

        expect(screen.getByText(RICE)).toBeTruthy();
        expect(ways.onLeave).toHaveBeenCalledTimes(1);
    });

    it('says it from the loading frame too, by the route\u2019s recipe id', async () => {
        const ways = await mount({ kind: 'pending', retry: vi.fn() }, 'r1');

        await user.click(screen.getByRole('button', { name: 'Exit cooking mode' }));
        await settle();

        expect(screen.getByText(RICE)).toBeTruthy();
        expect(ways.onLeave).toHaveBeenCalledTimes(1);
    });

    it('leaves with no message when no timer runs', async () => {
        const ways = await mount(ready());

        await user.click(screen.getByRole('button', { name: 'Exit cooking mode' }));
        await settle();

        expect(screen.queryByText(/timer/u)).toBeNull();
        expect(ways.onLeave).toHaveBeenCalledTimes(1);
    });

    it('leaves with no message when the only timer is another recipe\u2019s', async () => {
        const ways = await mount(ready(), 'other');

        await user.click(screen.getByRole('button', { name: 'Exit cooking mode' }));
        await settle();

        expect(screen.queryByText(/timer/u)).toBeNull();
        expect(ways.onLeave).toHaveBeenCalledTimes(1);
    });

    it('says it on Android Back, through the back-intercept registry, then leaves', async () => {
        const back = installHardwareBackHandler();
        const ways = await mount(ready(), 'r1');

        try {
            expect(back.press()).toBe(true);
            expect(screen.getByText(RICE)).toBeTruthy();
            expect(ways.onLeave).toHaveBeenCalledTimes(1);
        } finally {
            back.restore();
        }
    });
});

describe('CookingScreen (native): the kept session has not answered', () => {
    it('shows the busy frame and no step, never a step the cook may not be on', async () => {
        const { kept } = makeKeptStore(new Map(), { gate: () => new Promise(() => undefined) });
        void kept.scope('user_test');
        const read = ready();

        render(
            <KeptSessionContext value={kept}>
                <CookingScreen read={read} recipeId="r1" onLeave={vi.fn()} onEdit={vi.fn()} onHome={vi.fn()} />
            </KeptSessionContext>,
            { wrapper: Marks },
        );
        await settle();

        expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
        expect(screen.queryByText(/of 6/u)).toBeNull();
    });
});

/** One step of three lines, so a tick after the opening still has a next line to go to. */
const KEPT_STEPS = [{ stepNumber: 1, instruction: 'Chop the onion. Heat the oil. Stir well.' }];

/** Open the screen over a kept session with these lines ticked; the record is read only after the screen mounted. */
const openOverTicks = async (lines: readonly number[]) => {
    const kept = await makeKeptTicks(KEPT_STEPS, lines);
    const recipe = makeCookingRecipe({ id: 'r1', title: TITLE, status: RecipeStatus.PUBLISHED, steps: KEPT_STEPS });
    render(
        <KeptSessionContext value={kept}>
            <CookingScreen read={ready({ recipe })} recipeId="r1" onLeave={vi.fn()} onEdit={vi.fn()} onHome={vi.fn()} />
        </KeptSessionContext>,
        { wrapper: Marks },
    );
    await settle();
    await settle(() => kept.scope('user_test'));
    await settle();
};

describe('CookingScreen (native): opening over kept ticks', () => {
    it.each([
        ['one line of three', [0]],
        ['every line', [0, 1, 2]],
    ])('does not take focus when %s arrives ticked with the record', async (_name, lines) => {
        await openOverTicks(lines);

        expect(screen.getByRole('checkbox', { name: 'Chop the onion.' }).getAttribute('aria-checked')).toBe('true');
        expect(spoken()).toEqual([]);
    });
});
