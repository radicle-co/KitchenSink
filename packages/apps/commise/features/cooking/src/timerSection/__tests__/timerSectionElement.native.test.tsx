/**
 * The section drawn from its mediator on native: the cook opens it, pauses and closes.
 *
 * Mutation lens: draw a web part, or wire a button to another action, and a row fails.
 */
import { NO_TIMER } from '@kitchensink/cooking-core';
import { createFocusRequestStore, FocusRequestProvider } from '@commise/ui/focus-request';
import { render, resolvedStyle } from '@commise/ui/testing/tamagui';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { type FC, type ReactElement } from 'react';
import type { PanResponderCallbacks } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { timerPrimaryFocusId } from '../../cookingFocusIds.js';
import { makeCookingWrapper } from '../../__fixtures__/makeCookingWrapper.native.js';
import { createTimerStore } from '../../timer/timerStore.js';
import { makeRunning } from '../__fixtures__/makeSectionTimers.js';
import { timerSectionElement } from '../timerSectionElement.js';
import { useTimerSection } from '../useTimerSection.js';

const focused = vi.hoisted(() => vi.fn<(node: Element, type: string) => void>());
const backs = vi.hoisted((): { press: (() => boolean) | undefined } => ({ press: undefined }));
const pans = vi.hoisted((): { config: PanResponderCallbacks | undefined } => ({ config: undefined }));

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: focused },
        // jsdom delivers no touch gestures, so the config the leaf gives `PanResponder` is read and called.
        PanResponder: {
            create: (config: PanResponderCallbacks) => {
                pans.config = config;

                return { panHandlers: {} };
            },
        },
        BackHandler: {
            addEventListener: (_name: string, listener: () => boolean) => {
                backs.press = listener;

                return { remove: () => (backs.press = undefined) };
            },
        },
    };
});

afterEach(cleanup);

const focus = createFocusRequestStore();

const Section: FC<{ readonly room?: { width: number; height: number } }> = ({ room = { width: 390, height: 844 } }) => {
    const model = useTimerSection({
        recipeId: 'r1',
        recipeOf: () => undefined,
        language: 'en',
        locale: 'en-US',
        press: 'tap',
        room: { ...room, scale: 1 },
        focus,
        focusAfterGone: () => undefined,
        step: { stepIndex: 0, lines: ['Boil for 5 min.'], timerSeconds: 300, stepDigest: 'd' },
    });
    const section: ReactElement | null = timerSectionElement(model, { room: { ...room, scale: 1 } });

    return (
        <>
            <button type="button" onClick={model.start}>
                begin
            </button>
            {section}
        </>
    );
};

const press = (name: string | RegExp) => {
    act(() => {
        fireEvent.click(screen.getByRole('button', { name }));
    });
};

describe('timerSectionElement on native', () => {
    it('opens the closed bar, pauses, and closes on Back', () => {
        const { Wrapper } = makeCookingWrapper(createTimerStore(NO_TIMER));
        render(
            <Wrapper>
                <FocusRequestProvider store={focus}>
                    <Section />
                </FocusRequestProvider>
            </Wrapper>,
        );

        press('begin');
        press(/Open\.$/u);
        press(/^Pause .* timer$/u);
        expect(screen.getByRole('button', { name: /^Resume .* timer$/u })).toBeTruthy();
        press(/^Cancel .* timer$/u);
        expect(focused).toHaveBeenLastCalledWith(screen.getByRole('button', { name: /^Undo, .* timer$/u }), 'focus');
        press(/^Undo, .* timer$/u);
        expect(focused).toHaveBeenLastCalledWith(screen.getByRole('button', { name: /^Resume .* timer$/u }), 'focus');
        act(() => {
            expect(backs.press?.()).toBe(true);
        });
        expect(screen.getByRole('button', { name: /Open\.$/u })).toBeTruthy();
        // With the section closed, Back is not the tray's.
        expect(backs.press?.()).toBe(false);
    });

    it('opens on a pull up on the closed bar', () => {
        const { Wrapper } = makeCookingWrapper(createTimerStore(NO_TIMER));
        render(
            <Wrapper>
                <FocusRequestProvider store={focus}>
                    <Section />
                </FocusRequestProvider>
            </Wrapper>,
        );
        press('begin');
        // The release handler reads only the gesture state, and a real responder event cannot be built here.
        const release = pans.config?.onPanResponderRelease as (event: unknown, gesture: unknown) => void;

        act(() => {
            release(undefined, { dx: 0, dy: -120, vy: -1 });
        });

        expect(screen.getByRole('heading', { name: '1 timer' })).toBeTruthy();
    });

    it.each([
        ['upright', { width: 390, height: 844 }, ['12px', '8px'], ['16px', '16px'], '48px'],
        ['sideways', { width: 844, height: 390 }, ['8px', '8px'], ['24px', '0px'], '48px'],
        ['narrow sideways', { width: 667, height: 375 }, ['16px', '6px'], ['24px', '24px'], null],
        ['on a desktop', { width: 1280, height: 800 }, ['12px', '8px'], ['32px', '0px'], '48px'],
    ])('owns its top and its sides %s', (_, room, [strip, bar], [start, end], rowHeight) => {
        const { Wrapper } = makeCookingWrapper(createTimerStore(NO_TIMER));
        render(
            <Wrapper>
                <FocusRequestProvider store={focus}>
                    <Section room={room} />
                </FocusRequestProvider>
            </Wrapper>,
        );
        press('begin');
        press(/Open\.$/u);

        const pads = (id: string) => {
            const node = screen.getByTestId(id);

            return [resolvedStyle(node, 'paddingInlineStart'), resolvedStyle(node, 'paddingInlineEnd')];
        };

        const top = screen.getByTestId('open-strip');

        expect([resolvedStyle(top, 'height'), resolvedStyle(top, 'paddingTop')]).toEqual([strip, bar]);
        expect(pads('tray-row')).toEqual([start, end]);
        const heading = screen.queryByRole('heading', { name: '1 timer' });

        // The heading's row. Narrow sideways the section draws no heading: the step draws it beside its buttons.
        expect(heading === null ? null : resolvedStyle(heading.parentElement!, 'minHeight')).toBe(rowHeight);
    });

    it('closes on a pull down on the strip alone, where the heading stands beside the buttons', () => {
        const { Wrapper } = makeCookingWrapper(createTimerStore(NO_TIMER));
        render(
            <Wrapper>
                <FocusRequestProvider store={focus}>
                    <Section room={{ width: 667, height: 375 }} />
                </FocusRequestProvider>
            </Wrapper>,
        );
        press('begin');
        press(/Open\.$/u);
        expect(screen.queryByRole('heading', { name: '1 timer' })).toBeNull();
        // The release handler reads only the gesture state, and a real responder event cannot be built here.
        const release = pans.config?.onPanResponderRelease as (event: unknown, gesture: unknown) => void;

        act(() => {
            release(undefined, { dx: 0, dy: 120, vy: 1 });
        });

        expect(screen.getByRole('button', { name: /Open\.$/u })).toBeTruthy();
    });
});

describe('the height of the open rows on native', () => {
    it('limits the rows of eight timers to four whole rows and the fade (AE11)', () => {
        const timers = Array.from({ length: 8 }, (_, index) =>
            makeRunning({ id: String(index), endsAt: Date.now() + 60_000 }),
        );
        const { Wrapper } = makeCookingWrapper(createTimerStore({ timers, undo: [] }));
        const { container } = render(
            <Wrapper>
                <FocusRequestProvider store={focus}>
                    <Section />
                </FocusRequestProvider>
            </Wrapper>,
        );
        press(/Open\.$/u);

        const limited = [...container.querySelectorAll('div')].filter(
            (node) => getComputedStyle(node).maxHeight === '364px',
        );

        expect(limited).toHaveLength(1);
    });
});

describe('two running rows', () => {
    const drawTwo = () => {
        const timers = [
            makeRunning({ id: 'a', endsAt: Date.now() + 60_000 }),
            makeRunning({ id: 'b', endsAt: Date.now() + 120_000 }),
        ];
        const { Wrapper } = makeCookingWrapper(createTimerStore({ timers, undo: [] }));
        render(
            <Wrapper>
                <FocusRequestProvider store={focus}>
                    <Section />
                </FocusRequestProvider>
            </Wrapper>,
        );
    };

    it('gives the focus to the second row’s Pause when that row is asked for', () => {
        drawTwo();
        press(/Open\.$/u);
        const pause = screen.getAllByRole('button', { name: /^Pause .* timer$/u })[1]!;

        act(() => {
            focus.request(timerPrimaryFocusId('b'));
        });

        expect(focused).toHaveBeenLastCalledWith(pause, 'focus');
    });

    it('stands in no live region, closed or open', () => {
        drawTwo();
        // The time changes each second: a screen reader would speak it each second from inside a live region.
        const spoken = () =>
            screen
                .getAllByText(/\d:\d\d/u)
                .filter((node) => node.closest('[aria-live]:not([aria-live="off"]), [role="status"], [role="alert"]'));

        expect(spoken()).toEqual([]);
        press(/Open\.$/u);
        expect(spoken()).toEqual([]);
    });
});
