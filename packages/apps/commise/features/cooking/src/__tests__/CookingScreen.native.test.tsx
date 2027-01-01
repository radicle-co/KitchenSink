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
import { nativeTokens } from '@commise/ui/native';
import { render } from '@commise/ui/testing/tamagui';
import { KeptSessionContext } from '@commise/features-recipes/session';
import { RecipeStatus } from '@kitchensink/recipe-core';
import { fillTemplate, resolveMessages } from '@commise/i18n';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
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
import { pillOf } from '@commise/ui/testing/button-pill';

const user = userEvent.setup({ delay: null });

const keepAwake = vi.hoisted((): { available: boolean; calls: boolean[] } => ({ available: false, calls: [] }));
const viewport = vi.hoisted(() => ({ width: 390, height: 844, fontScale: 1 }));

// The live region is wrapped over the real one only to record the props the screen gives it.
const liveRegions = vi.hoisted((): { announceOnMount: (boolean | undefined)[] } => ({ announceOnMount: [] }));

vi.mock('@commise/ui/live-region', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@commise/ui/live-region')>();

    return {
        ...actual,
        LiveRegion: (props: ComponentProps<typeof actual.LiveRegion>) => {
            liveRegions.announceOnMount.push(props.announceOnMount);

            return <actual.LiveRegion {...props} />;
        },
    };
});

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
const fill = (button: HTMLElement) => getComputedStyle(pillOf(button)).backgroundColor;
// The filled tier paints a different surface from the quiet pair; Back is always quiet, so it is the reference.
const isFilled = (button: HTMLElement) => fill(button) !== fill(back());

const press = async (name: string | RegExp) => {
    await user.click(screen.getByRole('button', { name }));
    await settle();
};

const tick = (text: string) => user.click(screen.getByRole('checkbox', { name: text }));
const isDisabled = (button: HTMLElement) => button.getAttribute('aria-disabled') === 'true';

/** Every element whose computed face and size are a type role's. */
function inFace(root: HTMLElement, face: { readonly fontFamily: string; readonly fontSize: number }): HTMLElement[] {
    return Array.from(root.querySelectorAll<HTMLElement>('*')).filter((el) => {
        const style = getComputedStyle(el);

        return style.fontFamily === face.fontFamily && style.fontSize === `${String(face.fontSize)}px`;
    });
}

interface Face {
    readonly fontFamily: string;
    readonly fontSize: number;
}

/** A role's face, read at the regular class when the role has one style per container class. */
const faceOf = (style: Face | { readonly regular: Face }): Face => ('regular' in style ? style.regular : style);

const LARGE_TITLE = faceOf(nativeTokens.type.largeTitle);
// Read from the token, not from the focus-line seam: moving the seam and this test together must still fail.
const FOCUS_LINE = faceOf(nativeTokens.type.readingLarge);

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

    it('shows the focus line with its line count, and the rest as Then lines', async () => {
        await setup();

        expect(screen.getByText('Line 1 of 2')).toBeTruthy();
        expect(screen.getAllByRole('checkbox').map((box) => box.textContent)).toEqual([
            'Heat 1.5 tbsp. oil.',
            'Add the onion and cook 5 min.',
        ]);
    });

    it('previews the next step’s first line in the pinned foot, outside the scrolling body', async () => {
        await setup();

        const body = screen.getByTestId('cooking-scroll');
        const preview = screen.getByText('Add 2 tbsp. butter.');

        expect(screen.getByText('Next · step 2')).toBeTruthy();
        expect(screen.queryByText('Stir well.')).toBeNull();
        expect(body.contains(preview)).toBe(false);
        expect(
            preview.compareDocumentPosition(screen.getByRole('navigation')) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
    });

    it('cuts the preview to one line under 700 tall, and keeps the whole line in its text', async () => {
        viewport.height = 699;
        const { unmount } = await setup();
        expect(getComputedStyle(screen.getByText('Add 2 tbsp. butter.')).textOverflow).toBe('ellipsis');
        unmount();

        viewport.height = 700;
        await setup();
        const line = screen.getByText('Add 2 tbsp. butter.');
        expect(getComputedStyle(line).textOverflow).not.toBe('ellipsis');
        expect(line.textContent).toBe('Add 2 tbsp. butter.');
    });

    // The cut is measured in text, not pixels: at 1.2 times the text size an 800-tall phone holds 667 of the 700, so it cuts.
    it('cuts the preview at larger text on a phone that is tall enough at the normal size', async () => {
        viewport.height = 800;
        viewport.fontScale = 1.2;
        const { unmount } = await setup();
        expect(getComputedStyle(screen.getByText('Add 2 tbsp. butter.')).textOverflow).toBe('ellipsis');
        unmount();

        viewport.fontScale = 1;
        await setup();
        expect(getComputedStyle(screen.getByText('Add 2 tbsp. butter.')).textOverflow).not.toBe('ellipsis');
    });

    // D47 moved the preview into the scrolling step at 640 and under, where it has room, so it is never cut there.
    it('never cuts the preview once it sits in the scrolling step', async () => {
        viewport.fontScale = 2;
        await setup();
        expect(getComputedStyle(screen.getByText('Add 2 tbsp. butter.')).textOverflow).not.toBe('ellipsis');
    });

    // D47: under 40 rem of window height the preview is the last item of the scrolling step, so Back and Next keep the foot.
    it('keeps the preview in the pinned foot on a tall window and moves it into the scrolling step on a short one', async () => {
        await setup();
        expect(within(screen.getByTestId('cooking-foot')).getByText('Next · step 2')).toBeTruthy();
        expect(within(screen.getByTestId('cooking-scroll')).queryByText('Next · step 2')).toBeNull();
        cleanup();

        // 844 / 2 = 422 text units tall, under 640: the cook's text size counts, not the pixels.
        viewport.fontScale = 2;
        await setup();
        expect(within(screen.getByTestId('cooking-scroll')).getByText('Next · step 2')).toBeTruthy();
        expect(within(screen.getByTestId('cooking-foot')).queryByText('Next · step 2')).toBeNull();
        expect(within(screen.getByTestId('cooking-foot')).getByRole('button', { name: /^Back to / })).toBeTruthy();
        expect(
            within(screen.getByTestId('cooking-foot')).getByRole('button', { name: /^Next step, step/u }),
        ).toBeTruthy();
    });

    it('cuts over at 640 text units tall, 640 stays in the foot', async () => {
        viewport.height = 640;
        await setup();
        expect(within(screen.getByTestId('cooking-foot')).getByText('Next · step 2')).toBeTruthy();
        cleanup();

        viewport.height = 639;
        await setup();
        expect(within(screen.getByTestId('cooking-scroll')).getByText('Next · step 2')).toBeTruthy();
    });

    it('shows neither the preview nor Up next on the last step', async () => {
        await setup();

        for (let move = 0; move < 5; move += 1) {
            await user.click(forward());
            await settle();
        }

        expect(screen.getByText('Step 6 of 6')).toBeTruthy();
        expect(screen.queryByText(/^Next · step/u)).toBeNull();
        expect(screen.queryByText(/^Up next/u)).toBeNull();
    });

    it('names Back for the recipe on step 1, and leaves with it', async () => {
        const { onLeave } = await setup();

        expect(back().getAttribute('aria-label')).toBe('Back to the recipe');
        expect(back().textContent).toContain('Back');
        await user.click(back());
        await settle();
        expect(onLeave).toHaveBeenCalledTimes(1);
    });

    it('names Next by the step it opens, quiet and last', async () => {
        await setup();

        expect(forward().getAttribute('aria-label')).toBe('Next step, step 2');
        expect(isFilled(forward())).toBe(false);
    });

    it('moves the focus to the next unticked line when the focus line is ticked', async () => {
        await setup();

        await tick('Heat 1.5 tbsp. oil.');

        expect(screen.getByText('Line 2 of 2')).toBeTruthy();
        expect(screen.getByText('You ticked 1 line')).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Show' }).getAttribute('aria-expanded')).toBe('false');
        expect(screen.getAllByRole('checkbox').map((box) => box.textContent)).toEqual([
            'Add the onion and cook 5 min.',
        ]);
    });

    it('keeps Next quiet and working with lines unticked (ticking is never required)', async () => {
        await setup();

        await tick('Heat 1.5 tbsp. oil.');
        expect(isFilled(forward())).toBe(false);
        await user.click(forward());
        await settle();

        expect(screen.getByText('Step 2 of 6')).toBeTruthy();
    });

    it('opens the ticked lines with Show, and an unticked line above the focus becomes the focus again', async () => {
        await setup();

        await tick('Heat 1.5 tbsp. oil.');
        await press('Show');
        expect(screen.getByRole('checkbox', { name: 'Heat 1.5 tbsp. oil.' }).getAttribute('aria-checked')).toBe('true');

        await tick('Heat 1.5 tbsp. oil.');

        expect(screen.getByText('Line 1 of 2')).toBeTruthy();
        expect(screen.queryByText(/You ticked/u)).toBeNull();
    });

    it('says the plural once two lines are ticked', async () => {
        await setup();
        await user.click(forward());
        await settle();

        await tick('Add 2 tbsp. butter.');
        await tick('Stir well.');

        expect(screen.getByText('You ticked 2 lines')).toBeTruthy();
    });

    it('shows Up next in the body, with no preview, and a filled Start step n once every line is ticked', async () => {
        await setup();

        await tick('Heat 1.5 tbsp. oil.');
        await tick('Add the onion and cook 5 min.');

        const body = screen.getByTestId('cooking-scroll');
        expect(body.contains(screen.getByText('Up next · step 2'))).toBe(true);
        expect(body.contains(screen.getByText('Stir well.'))).toBe(true);
        expect(screen.queryByText('Next · step 2')).toBeNull();
        expect(screen.queryByText(/^Line \d/u)).toBeNull();
        expect(forward().textContent).toContain('Start step\u00a02');
        expect(isFilled(forward())).toBe(true);

        await user.click(forward());
        await settle();
        expect(screen.getByText('Step 2 of 6')).toBeTruthy();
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
        expect(screen.getByText('You ticked 1 line')).toBeTruthy();
        expect(screen.getByText('Line 2 of 2')).toBeTruthy();
    });

    it('hides the line count for a one-line step', async () => {
        await setup();
        await user.click(forward());
        await settle();
        await user.click(forward());
        await settle();

        expect(screen.getByText('Step 3 of 6')).toBeTruthy();
        expect(screen.queryByText(/^Line \d/u)).toBeNull();
        expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    });

    it('makes the last step’s forward Finish, quiet until its line is ticked, then filled', async () => {
        await setup();

        for (let step = 1; step < 6; step++) {
            await user.click(forward());
            await settle();
        }

        expect(screen.getByText('Step 6 of 6')).toBeTruthy();
        expect(forward().textContent).toContain('Finish');
        expect(isFilled(forward())).toBe(false);
        expect(screen.queryByText(/Next · step/u)).toBeNull();

        await tick('Serve.');
        expect(isFilled(forward())).toBe(true);
    });

    it('announces a step change politely with the place and the focus line', async () => {
        const { container } = await setup();

        await user.click(forward());
        await settle();

        const polite = Array.from(container.querySelectorAll('[aria-live="polite"]'));
        expect(polite.some((region) => region.textContent === 'Step 2 of 6. Add 2 tbsp. butter.')).toBe(true);
    });

    it('says nothing in the live region on opening, only after a move', async () => {
        const { container } = await setup();

        const polite = Array.from(container.querySelectorAll('[aria-live="polite"]'));
        // The region is mounted empty before there is anything to say (LiveRegion's Android rule).
        expect(polite.length).toBeGreaterThan(0);
        expect(polite.every((region) => region.textContent === '')).toBe(true);
    });

    it('starts Show closed again on every step', async () => {
        await setup();
        await tick('Heat 1.5 tbsp. oil.');
        await press('Show');
        await user.click(forward());
        await settle();
        await tick('Add 2 tbsp. butter.');

        expect(screen.getByRole('button', { name: 'Show' }).getAttribute('aria-expanded')).toBe('false');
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
        expect(screen.getByRole('checkbox', { name: 'Simmer the soup.' })).toBeTruthy();
    });

    it('exits to the recipe with Exit', async () => {
        const { onLeave } = await setup();

        await press('Exit cooking mode');

        expect(onLeave).toHaveBeenCalledTimes(1);
    });
});

// The screen reads the window once, because a leaf never reads the device; under 360 the place takes its
// own row and the Back and Next chevrons hide, so the labels keep one line. 360 itself is the wide layout.
describe('CookingScreen (native): the under-360 layout', () => {
    const glyphs = (el: HTMLElement) => el.querySelectorAll('[data-commise-stub="icon"]').length;
    const topBar = () => screen.getByTestId('cooking-top-bar');

    it('at 359 puts the place on its own row and draws no chevrons, keeping both labels', async () => {
        viewport.width = 359;
        await setup();

        expect(getComputedStyle(topBar()).flexDirection).toBe('column');
        expect(glyphs(back())).toBe(0);
        expect(glyphs(forward())).toBe(0);
        expect(back().textContent).toContain('Back');
        expect(forward().textContent).toContain('Next step');
    });

    // The filled tier needs a glyph (the design system's primary button requires one), so on native the filled control keeps
    // its chevron when narrow and only the quiet controls lose theirs. Web hides it with CSS, so the platforms differ here.
    it('at 359 keeps the chevron on a filled forward control, and both labels whole', async () => {
        viewport.width = 359;
        await setup();
        await tick('Heat 1.5 tbsp. oil.');
        await tick('Add the onion and cook 5 min.');

        expect(isFilled(forward())).toBe(true);
        expect(glyphs(forward())).toBe(1);
        expect(glyphs(back())).toBe(0);
        expect(forward().textContent).toContain('Start step\u00a02');
        expect(back().textContent).toContain('Back');
    });

    it('at 360 keeps the place beside Exit and draws a chevron on each', async () => {
        viewport.width = 360;
        await setup();

        expect(getComputedStyle(topBar()).flexDirection).toBe('row');
        expect(glyphs(back())).toBe(1);
        expect(glyphs(forward())).toBe(1);
    });

    // The 360 is measured in text, like web's 22.5rem: the width is divided by the cook's text size.
    it('at twice the text size takes the narrow layout under 720 wide, and the wide one at 720', async () => {
        viewport.fontScale = 2;
        viewport.width = 719;
        const { unmount } = await setup();
        expect(getComputedStyle(topBar()).flexDirection).toBe('column');
        expect(glyphs(back())).toBe(0);
        expect(glyphs(forward())).toBe(0);
        unmount();

        viewport.width = 720;
        await setup();
        expect(getComputedStyle(topBar()).flexDirection).toBe('row');
        expect(glyphs(back())).toBe(1);
        expect(glyphs(forward())).toBe(1);
    });
});

// At the largest text the step body scrolls; the place, Exit, Back and Next stay pinned, nothing truncated.
describe('CookingScreen (native): the body scrolls between a pinned top bar and nav', () => {
    it('puts the step in the scrolling body, and the top bar and nav outside it', async () => {
        await setup();

        const body = screen.getByTestId('cooking-scroll');

        expect(body.contains(screen.getByRole('region', { name: 'Step\u00a01 of 6' }))).toBe(true);
        expect(body.contains(screen.getByTestId('cooking-top-bar'))).toBe(false);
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
        const { container } = await setup();
        await user.click(forward());
        await settle();
        expect(screen.getByText('Step 2 of 6')).toBeTruthy();

        await drag(SWIPE_LEFT.from, SWIPE_LEFT.to);
        expect(screen.getByText('Step 3 of 6')).toBeTruthy();
        const polite = Array.from(container.querySelectorAll('[aria-live="polite"]'));
        expect(polite.some((region) => region.textContent === 'Step 3 of 6. Roast for 40 min.')).toBe(true);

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

        await drag(SWIPE_LEFT.from, SWIPE_LEFT.to, screen.getByTestId('cooking-scroll'));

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

// The focus line and the title never share a size: readingLarge and largeTitle never appear on one screen.
describe('CookingScreen (native): the focus-line role and the title role never share a screen', () => {
    it('draws nothing in the largeTitle face in any step state', async () => {
        const { container } = await setup();

        expect(inFace(container, LARGE_TITLE)).toHaveLength(0);
        await tick('Heat 1.5 tbsp. oil.');
        await press('Show');
        expect(inFace(container, LARGE_TITLE)).toHaveLength(0);
        await tick('Add the onion and cook 5 min.');
        expect(inFace(container, LARGE_TITLE)).toHaveLength(0);
    });

    it('draws nothing in the focus-line face on Done', async () => {
        const { container } = await setup();

        for (let step = 0; step < 6; step++) {
            await user.click(forward());
            await settle();
        }

        expect(screen.getByRole('heading', { name: 'All 6 steps done' })).toBeTruthy();
        expect(inFace(container, FOCUS_LINE)).toHaveLength(0);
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
    it('names the forward control Start step 6 once the step 5 line is ticked, and Finish on step 6', async () => {
        await setup();

        for (let step = 1; step < 5; step++) {
            await user.click(forward());
            await settle();
        }

        await tick('Carve.');
        expect(screen.getByRole('button', { name: 'Start step 6' })).toBeTruthy();

        await user.click(forward());
        await settle();
        expect(screen.getByRole('button', { name: 'Finish' })).toBeTruthy();
        expect(screen.getByRole('region', { name: 'Step 6 of 6' })).toBeTruthy();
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

describe('CookingScreen (native): what the live region says after a tick', () => {
    const said = () =>
        Array.from(document.querySelectorAll('[aria-live="polite"]')).map((region) => region.textContent);

    it('keeps the words of the move when a line is ticked afterwards', async () => {
        await setup();
        await user.click(forward());
        await settle();
        expect(said()).toContain('Step 2 of 6. Add 2 tbsp. butter.');

        await tick('Add 2 tbsp. butter.');

        expect(said()).toContain('Step 2 of 6. Add 2 tbsp. butter.');
        expect(said()).not.toContain('Step 2 of 6. Stir well.');
    });

    it('says only the place on arriving at a step whose lines are all ticked', async () => {
        await setup();
        await user.click(forward());
        await settle();
        await tick('Add 2 tbsp. butter.');
        await tick('Stir well.');
        await tick('Season.');
        await user.click(forward());
        await settle();
        await user.click(back());
        await settle();

        expect(said()).toContain('Step 2 of 6.');
    });
});

// A tick moves the ticked row out of the list, and Cook it again unmounts the focused Done action, so the screen-reader
// cursor would be lost. It goes to the control that does the cook's next job (designer D13), and only after a tick or
// Cook it again: opening a step, and pressing Back or Next, leave it where it is.
describe('CookingScreen (native): screen-reader focus when the focused control goes away', () => {
    const focused = () => vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mock.calls.map(([node]) => node);

    it('does not take focus on opening, and leaves it on Next after a Next', async () => {
        await setup();
        await user.click(forward());
        await settle();

        expect(focused()).toEqual([]);
    });

    it('moves focus to the new focus line when a Then line is ticked', async () => {
        await setup();

        await tick('Heat 1.5 tbsp. oil.');

        expect(focused().at(-1)).toBe(screen.getByRole('checkbox', { name: 'Add the onion and cook 5 min.' }));
    });

    // A request is lowered when its control takes it, so a second request for the same control is heard too.
    it('moves focus again when the next Then line is ticked straight after', async () => {
        await setup(
            ready({
                recipe: makeCookingRecipe({
                    id: 'r1',
                    title: TITLE,
                    status: RecipeStatus.PUBLISHED,
                    steps: [{ stepNumber: 1, instruction: 'Chop the onion. Heat the oil. Stir well.' }],
                }),
            }),
        );

        // The focus row stays mounted as the focus moves down the step, so only a lowered request fires again.
        await tick('Chop the onion.');
        expect(focused()).toHaveLength(1);
        expect(focused().at(-1)).toBe(screen.getByRole('checkbox', { name: 'Heat the oil.' }));

        await tick('Heat the oil.');

        expect(focused()).toHaveLength(2);
        expect(focused().at(-1)).toBe(screen.getByRole('checkbox', { name: 'Stir well.' }));
    });

    it('moves focus to the forward control when the last line is ticked', async () => {
        await setup();
        await tick('Heat 1.5 tbsp. oil.');
        vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mockClear();

        await tick('Add the onion and cook 5 min.');

        expect(focused().at(-1)).toBe(forward());
    });

    it('moves focus to step 1’s forward control after Cook it again', async () => {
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

        expect(focused().at(-1)).toBe(forward());
        expect(screen.getByRole('button', { name: 'Next step, step 2' })).toBe(forward());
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
        expect(screen.queryByRole('navigation')).toBeNull();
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

        const body = screen.getByTestId('cooking-scroll');

        expect(body.contains(screen.getByRole('heading', { name: 'All 6 steps done' }))).toBe(true);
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

    // Android does not reliably speak text a live region mounts with, and Cook it again mounts the step's region again.
    it('mounts the step announcement empty and fills it, so Cook it again is spoken on Android', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        await setup();
        await finish();
        liveRegions.announceOnMount = [];

        act(() => {
            vi.advanceTimersByTime(DONE_SETTLE_MS);
        });
        await press('Cook it again');

        expect(liveRegions.announceOnMount.length).toBeGreaterThan(0);
        expect(liveRegions.announceOnMount.every((asked) => asked === true)).toBe(true);
    });

    it('cooks it again from step 1, line 1, with every tick cleared', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        await setup();
        await tick('Heat 1.5 tbsp. oil.');
        await finish();

        act(() => {
            vi.advanceTimersByTime(DONE_SETTLE_MS);
        });
        await press('Cook it again');

        expect(screen.getByText('Step 1 of 6')).toBeTruthy();
        expect(screen.getByText('Line 1 of 2')).toBeTruthy();
        expect(screen.queryByText(/You ticked/u)).toBeNull();
        expect(keepAwake.calls.at(-1)).toBe(true);
    });
});

/**
 * Leaving with a timer of this recipe still going: Exit and Back on step 1 say so first, then leave, in every state the
 * screen can be in. A timer of another recipe says nothing. The real store, the real host and the real copy.
 */
describe('CookingScreen: leaving with a timer', () => {
    const en = resolveMessages(cookingMessages, 'en');
    const RICE = fillTemplate(en.exit.timerRunningNative, { label: 'Rice' });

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
    const focused = () => vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mock.calls.map(([node]) => node);

    it.each([
        ['one line of three', [0]],
        ['every line', [0, 1, 2]],
    ])('does not take focus when %s arrives ticked with the record', async (_name, lines) => {
        await openOverTicks(lines);

        expect(screen.getByRole('button', { name: 'Show' })).toBeTruthy();
        expect(focused()).toEqual([]);
    });

    it('still moves focus to the new focus line on a tick after that opening', async () => {
        await openOverTicks([0]);

        await tick('Heat the oil.');

        expect(focused()).toEqual([screen.getByRole('checkbox', { name: 'Stir well.' })]);
    });
});
