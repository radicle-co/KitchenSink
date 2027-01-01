/**
 * The timer dock on the native cooking screen: the offer under a step that has a length, the row it starts, and where
 * the screen-reader cursor goes after Start, Cancel, Undo and Stop. Real store, real snackbar, real copy; only the
 * screen-reader focus event is doubled, because react-native-web does not implement it.
 * Mutation lens: a Start that leaves the cursor where it was, a Cancel that sends it to Undo, or a Cancel or Stop on
 * Done that leaves the cursor off the title each fail a row here.
 */
import { stepDigestsOf } from '@kitchensink/cooking-core';
import { render } from '@commise/ui/testing/tamagui';
import { RecipeStatus } from '@kitchensink/recipe-core';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AccessibilityInfo } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { settle } from '../__fixtures__/settleKept.js';
import { makeCookingRecipe } from '../__fixtures__/makeCookingRecipe.js';
import { DockHeightContext } from '../dockHeightContext.js';
import { makeCookingWrapper } from '../__fixtures__/makeCookingWrapper.native.js';
import { CookingScreen } from '../CookingScreen.native.js';

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: vi.fn() },
    };
});

const MINUTE = 60_000;
const STEPS = [
    { stepNumber: 1, instruction: 'Chop the onion.' },
    { stepNumber: 2, instruction: 'Roast for 20 min.', timerSeconds: 1200 },
    { stepNumber: 3, instruction: 'Serve.' },
];
const user = userEvent.setup({ delay: null });

async function setup(reportFoot: (height: number) => void = vi.fn()) {
    const { Wrapper, store } = makeCookingWrapper();
    const read = {
        kind: 'ready' as const,
        recipe: makeCookingRecipe({ id: 'r1', status: RecipeStatus.PUBLISHED, steps: STEPS }),
        viewerIsOwner: true,
    };

    render(
        <DockHeightContext value={reportFoot}>
            <CookingScreen read={read} recipeId="r1" onLeave={vi.fn()} onEdit={vi.fn()} onHome={vi.fn()} />
        </DockHeightContext>,
        { wrapper: Wrapper },
    );
    await settle();
    await settle();

    return { store };
}

const openSection = () => press(/Open\.$/u);
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (name: string | RegExp) => user.click(button(name));

/** A layout handler, as react-native-web keeps it on a View's node. */
const isLayoutHandler = (value: unknown): value is (event: unknown) => void => typeof value === 'function';

/** Fires the foot's layout the way the native host does: react-native-web keeps the handler on the foot's View. */
function layOutFoot(height: number): void {
    const foot = screen.getByTestId('cooking-foot').parentElement;

    const handler: unknown = foot === null ? undefined : Reflect.get(foot, '__reactLayoutHandler');

    if (!isLayoutHandler(handler)) {
        throw new Error('The foot carries no layout handler.');
    }

    act(() => {
        handler({ nativeEvent: { layout: { x: 0, y: 0, width: 390, height } } });
    });
}

/** The alarm's one reading group, found by its FULL label: the headline, the overline and the step's words. */
const alarmWords = () =>
    screen.getByLabelText(/^1 min timer done\. Step.2 timer · rang 1 min ago\. Step.2: Roast for 20 min\.$/u);

const cursor = () => vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mock.calls.at(-1)?.[0];

beforeEach(() => {
    vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mockClear();
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

describe('CookingScreen (native): the timer dock', () => {
    it('draws the section inside the page’s dock', async () => {
        await setup();
        await press(/^Next step, step 2/u);
        await press('Start 20 min');

        expect(screen.getByTestId('cooking-foot').contains(button(/Open\.$/u))).toBe(true);
    });

    it('draws no section while no timer is live', async () => {
        await setup();

        expect(screen.queryByRole('button', { name: /Open\.$/u })).toBeNull();

        await press(/^Next step, step 2/u);
        await press('Start 20 min');

        expect(button(/Open\.$/u)).toBeTruthy();
    });

    it('offers no timer on a step with no length', async () => {
        await setup();

        expect(screen.queryByRole('button', { name: /^Start \d/ })).toBeNull();
    });

    it('starts the offered timer and moves the cursor to the started line', async () => {
        await setup();
        await press(/^Next step, step 2/u);
        await press('Start 20 min');

        expect(cursor()).toBe(screen.getByLabelText('20 minute timer started'));
        expect(screen.queryByRole('button', { name: /^Start \d/ })).toBeNull();
    });

    it('Pause moves the cursor to Resume, and Resume back to Pause', async () => {
        await setup();
        await press(/^Next step, step 2/u);
        await press('Start 20 min');
        await openSection();
        await press(/^Pause /);

        expect(cursor()).toBe(button(/^Resume /));

        await press(/^Resume /);

        expect(cursor()).toBe(button(/^Pause /));
    });

    it('Cancel returns the offer and moves the cursor to the row’s Undo', async () => {
        await setup();
        await press(/^Next step, step 2/u);
        await press('Start 20 min');
        await openSection();
        await press(/^Cancel /);

        expect(cursor()).toBe(button(/^Undo, /u));

        await press('Close');

        expect(button('Start 20 min')).toBeTruthy();
    });

    it('Undo brings the timer back and moves the cursor to its Pause control', async () => {
        await setup();
        await press(/^Next step, step 2/u);
        await press('Start 20 min');
        await openSection();
        await press(/^Cancel /);
        await press(/^Undo, /u);

        expect(cursor()).toBe(button(/^Pause /));
    });

    it('keeps the foot reported, and not reported as 0, after the only timer is cancelled and Undo shows', async () => {
        const report = vi.fn();
        await setup(report);
        // The loading page's dock has gone by now, and took its height back with it.
        report.mockClear();
        await press(/^Next step, step 2/u);
        await press('Start 20 min');
        layOutFoot(150);
        await openSection();
        await press(/^Cancel /);
        layOutFoot(96);

        expect(report.mock.calls).toEqual([[150], [96]]);
    });

    it('a ring opens the alarm, and Stop alarm takes the timer away', async () => {
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
        const { store } = await setup();
        const disconnect = store.connect();

        act(() => {
            store.start({
                recipeId: 'r1',
                stepIndex: 1,
                stepDigest: stepDigestsOf(STEPS)[1] ?? '',
                label: undefined,
                origin: { kind: 'added' },
                durationMs: MINUTE,
            });
        });
        act(() => {
            vi.advanceTimersByTime(2 * MINUTE);
        });

        expect(button(/^Stop alarm/)).toBeTruthy();
        expect(alarmWords()).toBeTruthy();

        await settle(() => fireEvent.click(button(/^Stop alarm/)));

        expect(store.getSnapshot().timers).toEqual([]);
        disconnect();
        vi.useRealTimers();
    });
});

describe('CookingScreen (native): a timer that ends on its own (decisions/0138 section 10)', () => {
    const startAndRing = async (focusOn: RegExp | undefined) => {
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
        const { store } = await setup();
        const disconnect = store.connect();

        act(() => {
            store.start({
                recipeId: 'r1',
                stepIndex: 1,
                stepDigest: stepDigestsOf(STEPS)[1] ?? '',
                label: undefined,
                origin: { kind: 'added' },
                durationMs: MINUTE,
            });
        });

        if (focusOn !== undefined) {
            await settle(() => fireEvent.click(button(/Open\.$/u)));
            // React Native reports keyboard and D-pad focus on a Pressable; it does not report the screen-reader
            // cursor.
            await settle(() => fireEvent.focus(button(focusOn)));
        }

        vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mockClear();
        act(() => {
            vi.advanceTimersByTime(2 * MINUTE);
        });

        return disconnect;
    };

    afterEach(() => {
        vi.useRealTimers();
    });

    it.each([/^Pause /, /^Cancel /])(
        'moves the cursor to the alarm words when the timer ends under a focused %s',
        async (control) => {
            const disconnect = await startAndRing(control);

            expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenLastCalledWith(alarmWords(), 'focus');
            disconnect();
        },
    );

    it('moves the cursor to the alarm words even when no Pause or Cancel was focused', async () => {
        const disconnect = await startAndRing(undefined);

        expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenLastCalledWith(alarmWords(), 'focus');
        disconnect();
    });
});

describe('CookingScreen (native): the cursor on Done', () => {
    const toDone = async () => {
        await press(/^Next step, step 2/u);
        await press('Start 20 min');
        await press(/^Next step, step 3/u);
        await press(/^Finish/u);
        await press('Keep it');
    };

    // The title remounts, so each move goes to a new node: count the moves, then read where the last one went.
    const moves = () => vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mock.calls.length;

    const titleIsLast = () => {
        expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenLastCalledWith(
            screen.getByRole('heading', { name: /steps? done/iu }),
            'focus',
        );
    };

    it('keeps the cursor on the row’s Undo when Cancel takes the last timer on Done', async () => {
        await setup();
        await toDone();
        await openSection();

        await press(/^Cancel /);

        expect(cursor()).toBe(button(/^Undo, /u));
    });

    it('moves the cursor to the title when Stop takes the ringing row away on Done', async () => {
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
        const { store } = await setup();
        const disconnect = store.connect();

        const click = async (name: RegExp) => {
            await settle(() => fireEvent.click(button(name)));
        };

        await click(/^Next step, step 2/u);
        await click(/^Start 20 min/u);
        await click(/^Next step, step 3/u);
        await click(/^Finish/u);
        await click(/^Keep it/u);
        act(() => {
            vi.advanceTimersByTime(21 * MINUTE);
        });
        const opened = moves();

        await click(/^Stop alarm/);

        expect(moves()).toBe(opened + 1);
        titleIsLast();
        disconnect();
        vi.useRealTimers();
    });
});
