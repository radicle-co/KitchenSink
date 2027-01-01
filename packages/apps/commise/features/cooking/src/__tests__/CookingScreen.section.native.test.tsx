/**
 * The timer section on the native cooking page: a tap closes it and a scroll does not (KTD14), Back closes the Finish
 * question on the last step, and its two answers open the end screen (R31).
 *
 * Mutation lens: close on a scroll, keep the section open over a tap, let Back leave the page, or finish past a running
 * timer, and a row fails.
 */
import { KeptSessionContext } from '@commise/features-recipes/session';
import { render, resolvedStyle } from '@commise/ui/testing/tamagui';
import { RecipeStatus } from '@kitchensink/recipe-core';
import { act, cleanup, createEvent, fireEvent, screen } from '@testing-library/react';
import { AccessibilityInfo } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeCookingRecipe } from '../__fixtures__/makeCookingRecipe.js';
import { makeCookingWrapper } from '../__fixtures__/makeCookingWrapper.native.js';
import { makeKeptStore } from '../__fixtures__/makeKeptStore.js';
import { settle } from '../__fixtures__/settleKept.js';
import { AlarmSoundContext } from '../timer/alarmSound.js';
import { CookingScreen } from '../CookingScreen.native.js';

const backs = vi.hoisted((): (() => boolean)[] => []);
/** Empty: the window the test environment gives, which measures nothing. */
const viewport = vi.hoisted((): { width?: number; height?: number; fontScale?: number } => ({}));

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        useWindowDimensions: () => ({ ...actual.useWindowDimensions(), ...viewport }),
        AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: vi.fn() },
        // React Native asks the listener added last first.
        BackHandler: {
            addEventListener: (_name: string, listener: () => boolean) => {
                backs.push(listener);

                return { remove: () => void backs.splice(backs.indexOf(listener), 1) };
            },
        },
    };
});

const STEPS = [
    { stepNumber: 1, instruction: 'Roast for 20 min.', timerSeconds: 1200 },
    { stepNumber: 2, instruction: 'Butter the dish. Serve.' },
];

async function setup(onLeave = vi.fn(), steps: typeof STEPS = STEPS) {
    const { Wrapper, store } = makeCookingWrapper();
    const read = {
        kind: 'ready' as const,
        recipe: makeCookingRecipe({ id: 'r1', status: RecipeStatus.PUBLISHED, steps }),
        viewerIsOwner: true,
    };

    render(<CookingScreen read={read} recipeId="r1" onLeave={onLeave} onEdit={vi.fn()} onHome={vi.fn()} />, {
        wrapper: Wrapper,
    });
    await settle();
    await settle();

    return { store };
}

const press = async (name: string | RegExp): Promise<void> => {
    await settle(() => fireEvent.click(screen.getByRole('button', { name })));
};

const button = (name: string | RegExp) => screen.queryByRole('button', { name });

/** A finger that goes down on the page above the dock and comes up `travel` px lower. */
function touch(travel: number, target: Element = screen.getByRole('main').firstElementChild!): void {
    const finger = (type: 'touchStart' | 'touchEnd', pageY: number) => {
        // react-native-web's responder system reads the touch list.
        const touches = [{ identifier: 1, force: 0, clientX: 0, clientY: pageY, pageX: 0, pageY, target }];
        const event = createEvent[type](target, {
            changedTouches: touches,
            touches: type === 'touchEnd' ? [] : touches,
        });
        // The host's native event holds the place of the finger; a browser's touch event does not.
        Object.defineProperties(event, { pageX: { value: 0 }, pageY: { value: pageY } });
        act(() => {
            fireEvent(target, event);
        });
    };

    finger('touchStart', 100);
    finger('touchEnd', 100 + travel);
}

afterEach(() => {
    vi.useRealTimers();
    delete viewport.width;
    delete viewport.height;
    cleanup();
    backs.length = 0;
});

describe('the open section and the page', () => {
    it('gives the closed bar its own space at both sides', async () => {
        await setup();
        await press('Start 20 min');

        expect(resolvedStyle(screen.getByTestId('bar-body'), 'paddingLeft')).toBe('16px');
        expect(resolvedStyle(screen.getByTestId('bar-body'), 'paddingRight')).toBe('16px');
    });

    it('stays open after a scroll and closes after a tap', async () => {
        await setup();
        await press('Start 20 min');
        await press(/Open\.$/u);

        touch(80);
        expect(button('Close')).not.toBeNull();

        touch(2);
        expect(button('Close')).toBeNull();
        expect(button(/Open\.$/u)).not.toBeNull();
    });
});

describe('a tap on a control of the page while the section is open', () => {
    it('closes it, and the tick box still ticks', async () => {
        Object.assign(viewport, { width: 390, height: 844 });
        await setup();
        await press('Start 20 min');
        await press(/^Next step, step 2/u);
        await press(/Open\.$/u);
        const box = screen.getByRole('checkbox', { name: 'Butter the dish.' });

        touch(2, box);
        await settle(() => fireEvent.click(box));

        expect(button('Close')).toBeNull();
        expect(screen.getByRole('checkbox', { name: 'Butter the dish.' }).getAttribute('aria-checked')).toBe('true');
    });
});

describe('a press on Start with the section open', () => {
    it('closes it with no touch, and the cursor goes to the started line (AE38)', async () => {
        // A phone, where the step and its Start stay with the section open.
        Object.assign(viewport, { width: 390, height: 844 });
        const { store } = await setup();
        act(() => {
            store.start({
                recipeId: 'r1',
                stepIndex: 1,
                stepDigest: 'd',
                label: undefined,
                origin: { kind: 'added' },
                durationMs: 60_000,
            });
        });
        await press(/Open\.$/u);

        // A screen reader presses with no finger on the page, so nothing else closes the section.
        vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mockClear();
        await press('Start 20 min');

        expect(button('Close')).toBeNull();
        expect(vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mock.calls.at(-1)?.[0]).toBe(
            screen.getByLabelText('20 minute timer started'),
        );
    });
});

describe('the Finish question on a phone', () => {
    const ask = async () => {
        const onLeave = vi.fn();
        const made = await setup(onLeave);
        await press('Start 20 min');
        await press(/^Next step, step 2/u);
        await press(/^Finish/u);

        return { ...made, onLeave };
    };

    it('closes on the phone’s Back, and the cook is still on the last step', async () => {
        const { onLeave } = await ask();

        await settle(() => {
            expect(backs.at(-1)?.()).toBe(true);
        });

        expect(button('Stop it')).toBeNull();
        expect(button(/^Finish/u)).not.toBeNull();
        expect(onLeave).not.toHaveBeenCalled();
    });

    it('Stop it opens the end screen with no timer', async () => {
        const { store } = await ask();

        await press('Stop it');

        expect(store.getSnapshot().timers).toHaveLength(0);
        expect(button('Cook it again')).not.toBeNull();
    });
});

describe('a timer that rings while the session loads (D101)', () => {
    it('is silent until the page has its Stop, then rings once', async () => {
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
        const { Wrapper, store } = makeCookingWrapper();
        const { kept } = makeKeptStore();
        const sound = { play: vi.fn(), stop: vi.fn(), prime: vi.fn() };
        const disconnect = store.connect();
        store.start({
            recipeId: 'r1',
            stepIndex: 0,
            stepDigest: 'd',
            label: undefined,
            origin: { kind: 'added' },
            durationMs: 60_000,
        });
        const read = {
            kind: 'ready' as const,
            recipe: makeCookingRecipe({ id: 'r1', status: RecipeStatus.PUBLISHED, steps: STEPS }),
            viewerIsOwner: true,
        };
        render(
            <KeptSessionContext value={kept}>
                <AlarmSoundContext value={sound}>
                    <CookingScreen read={read} recipeId="r1" onLeave={vi.fn()} onEdit={vi.fn()} onHome={vi.fn()} />
                </AlarmSoundContext>
            </KeptSessionContext>,
            { wrapper: Wrapper },
        );
        await settle(() => vi.advanceTimersByTime(120_000));

        expect(sound.play).not.toHaveBeenCalled();

        await settle(() => kept.scope('user_test'));
        await settle();

        expect(button('Stop alarm')).not.toBeNull();
        expect(sound.play).toHaveBeenCalledOnce();
        disconnect();
    });
});

describe('the end title on a small phone (D215)', () => {
    afterEach(() => {
        delete viewport.width;
        delete viewport.height;
        delete viewport.fontScale;
    });

    it('says the short words where the title with the count needs a second line', async () => {
        Object.assign(viewport, { width: 320, height: 568, fontScale: 2 });
        const steps = Array.from({ length: 12 }, (_, n) => ({ stepNumber: n + 1, instruction: 'Serve.' }));
        await setup(vi.fn(), steps);

        for (let step = 1; step < 12; step += 1) {
            await press(/^Next step/u);
        }

        await press(/^Finish/u);

        expect(screen.queryByRole('heading', { name: 'All done' })).not.toBeNull();
    });
});
