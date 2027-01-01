/**
 * The tray and its pull on native.
 *
 * Mutation lens: close on a pull up, on a sideways move or on a short slow one, take a tap from the buttons, or lose the
 * heading's focus or the height limit, and a row fails.
 */
import { createFocusRequestStore, FocusRequestProvider } from '@commise/ui/focus-request';
import { Text } from '@commise/ui/text';
import { render } from '@commise/ui/testing/tamagui';
import { act, cleanup, fireEvent, renderHook, screen } from '@testing-library/react';
import { BackInterceptProvider } from '@commise/ui/back-intercept';
import { AccessibilityInfo, type PanResponderCallbacks } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

const backs = vi.hoisted((): { press: (() => boolean) | undefined } => ({ press: undefined }));
const pans = vi.hoisted((): { config: PanResponderCallbacks | undefined; created: number } => ({
    config: undefined,
    created: 0,
}));

// jsdom delivers no touch gestures, so the config the leaf gives `PanResponder` is read and called.
vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        BackHandler: {
            addEventListener: (_name: string, listener: () => boolean) => {
                backs.press = listener;

                return { remove: () => (backs.press = undefined) };
            },
        },
        PanResponder: {
            create: (config: PanResponderCallbacks) => {
                pans.config = config;
                pans.created += 1;

                return { panHandlers: {} };
            },
        },
        AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: vi.fn() },
    };
});

import { TIMER_TRAY_HEADING_FOCUS_ID } from '../timerFocusIds.js';
import { TimerTray } from '../TimerTray.native.js';
import { PullDownArea } from '../PullDownArea.native.js';
import { TrayHeading } from '../TrayHeading.native.js';
import { TrayScroller } from '../TrayScroller.js';
import { TrayRowFrame } from '../TrayRowFrame.native.js';
import { useTrayPull } from '../useTrayPull.native.js';

afterEach(() => {
    cleanup();
    vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mockClear();
});

const gesture = (dx: number, dy: number, vy: number) =>
    ({
        dx,
        dy,
        vy,
        vx: 0,
        moveX: 0,
        moveY: 0,
        x0: 0,
        y0: 0,
        numberActiveTouches: 1,
        stateID: 1,
        _accountsForMovesUpTo: 0,
    }) as const;

// The handlers under test read only the gesture state, and a real responder event cannot be built here.
const event = {} as Parameters<NonNullable<PanResponderCallbacks['onPanResponderRelease']>>[0];

const unhandled = vi.fn(() => false);

const draw = () => {
    const onPress = vi.fn();
    const store = createFocusRequestStore();
    render(
        <FocusRequestProvider store={store}>
            <BackInterceptProvider onUnhandled={unhandled}>
                <TimerTray onClose={onPress}>
                    <PullDownArea onPull={onPress}>
                        <TrayHeading heading="2 timers" close={{ label: 'Close', onPress }} closeBleed={0} />
                    </PullDownArea>
                    <TrayScroller label="2 timers">
                        <TrayRowFrame above={8} start={16} end={16}>
                            <Text typeRole="body">A row</Text>
                        </TrayRowFrame>
                    </TrayScroller>
                </TimerTray>
            </BackInterceptProvider>
        </FocusRequestProvider>,
    );

    return { onPress, store };
};

describe('TimerTray', () => {
    it('draws the heading, Close and the rows', () => {
        const { onPress } = draw();

        expect(screen.getByText('A row')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Close' }));
        expect(onPress).toHaveBeenCalledTimes(1);
    });

    it('takes the screen reader to its heading when it opens', () => {
        const { store } = draw();

        act(() => {
            store.request(TIMER_TRAY_HEADING_FOCUS_ID);
        });
        expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['far down', 0, 120, 0.1, 1],
        ['fast down', 0, 40, 1, 1],
        ['a little down, slowly', 0, 30, 0.1, 0],
        ['up', 0, -120, -1, 0],
        ['sideways', 140, 100, 1, 0],
    ])('a released pull %s', (_, dx, dy, vy, calls) => {
        const { onPress } = draw();

        act(() => {
            pans.config?.onPanResponderRelease?.(event, gesture(dx, dy, vy));
        });
        expect(onPress).toHaveBeenCalledTimes(calls);
    });

    it('leaves a tap to the buttons and takes only a vertical drag', () => {
        draw();
        const takes = (dx: number, dy: number) =>
            pans.config?.onMoveShouldSetPanResponderCapture?.(event, gesture(dx, dy, 0));

        expect(takes(0, 0)).toBe(false);
        expect(takes(30, 10)).toBe(false);
        expect(takes(0, 10)).toBe(false);
        expect(takes(0, 11)).toBe(true);
    });

    it('closes on Android Back and consumes it', () => {
        const { onPress } = draw();

        expect(backs.press?.()).toBe(true);
        expect(onPress).toHaveBeenCalledTimes(1);
        expect(unhandled).not.toHaveBeenCalled();
    });
});

describe('useTrayPull', () => {
    it('keeps one responder while the caller draws again, and calls the newest handler', () => {
        pans.created = 0;
        const first = vi.fn();
        const latest = vi.fn();
        const hook = renderHook(({ onPull }) => useTrayPull('down', onPull), { initialProps: { onPull: first } });

        hook.rerender({ onPull: latest });
        act(() => {
            pans.config?.onPanResponderRelease?.(event, gesture(0, 120, 0.5));
        });

        expect(pans.created).toBe(1);
        expect(latest).toHaveBeenCalledTimes(1);
        expect(first).not.toHaveBeenCalled();
    });
});
