/**
 * The tray and its pull on web.
 *
 * Mutation lens: close on a pull up, on a sideways move, on a short slow one or on a pull on the rows, lose the heading's
 * focus or the height limit, and a row fails.
 */
import { createFocusRequestStore, FocusRequestProvider } from '@commise/ui/focus-request';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { htmlElementOf } from '../../__fixtures__/htmlElementOf.js';
import { TIMER_TRAY_HEADING_FOCUS_ID } from '../timerFocusIds.js';
import { TimerTray } from '../TimerTray.js';
import { PullDownArea } from '../PullDownArea.js';
import { TrayHeading } from '../TrayHeading.js';
import { TrayScroller } from '../TrayScroller.js';
import { TrayRowFrame } from '../TrayRowFrame.js';

afterEach(cleanup);

const drag = (node: Element, dx: number, dy: number, ms = 400): void => {
    const event = (type: string, x: number, y: number, at: number): MouseEvent => {
        const made = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
        Object.defineProperty(made, 'timeStamp', { value: at });
        Object.defineProperty(made, 'isPrimary', { value: true });

        return made;
    };

    fireEvent(node, event('pointerdown', 0, 0, 1000));
    fireEvent(node, event('pointerup', dx, dy, 1000 + ms));
};

const pointer = (node: Element, type: string, id: number, y: number, at = 1000, isPrimary = id === 1): void => {
    const made = new MouseEvent(type, { bubbles: true, clientX: 0, clientY: y });
    Object.defineProperty(made, 'pointerId', { value: id });
    Object.defineProperty(made, 'isPrimary', { value: isPrimary });
    Object.defineProperty(made, 'timeStamp', { value: at });
    fireEvent(node, made);
};

const draw = () => {
    const onPress = vi.fn();
    const store = createFocusRequestStore();
    render(
        <FocusRequestProvider store={store}>
            <TimerTray onClose={onPress}>
                <PullDownArea onPull={onPress}>
                    <TrayHeading heading="2 timers" close={{ label: 'Close', onPress }} closeBleed={0} />
                </PullDownArea>
                <TrayScroller label="2 timers">
                    <TrayRowFrame above={8} start={16} end={16}>
                        <p>A row</p>
                    </TrayRowFrame>
                </TrayScroller>
            </TimerTray>
        </FocusRequestProvider>,
    );

    return { onPress, store };
};

const heading = () => screen.getByRole('heading', { name: '2 timers' });

describe('TimerTray', () => {
    it('draws the heading, Close and the rows', () => {
        const { onPress } = draw();

        expect(screen.getByText('A row')).toBeTruthy();
        expect(heading().parentElement?.className.split(' ')).toContain('min-h-[48px]');
        fireEvent.click(screen.getByRole('button', { name: 'Close' }));
        expect(onPress).toHaveBeenCalledTimes(1);
    });

    it('takes the focus on its heading when it opens', () => {
        const { store } = draw();

        act(() => {
            store.request(TIMER_TRAY_HEADING_FOCUS_ID);
        });
        expect(document.activeElement).toBe(heading());
    });

    it.each([
        ['far down', 0, 120, 400, 1],
        ['fast down', 0, 40, 20, 1],
        ['a little down, slowly', 0, 30, 400, 0],
        ['up', 0, -120, 400, 0],
        ['sideways', 140, 100, 400, 0],
    ])('a pull %s on the heading', (_, dx, dy, ms, calls) => {
        const { onPress } = draw();

        drag(heading(), dx, dy, ms);
        expect(onPress).toHaveBeenCalledTimes(calls);
    });

    it('captures the pointer only once it drags, so a click still reaches Close', () => {
        draw();
        const area = htmlElementOf(screen.getByRole('button', { name: 'Close' }).closest('.touch-none'));
        const capture = vi.fn();
        Object.assign(area, { setPointerCapture: capture });
        const close = screen.getByRole('button', { name: 'Close' });

        fireEvent.pointerDown(close, { clientX: 0, clientY: 0, buttons: 1, isPrimary: true });
        fireEvent.pointerMove(close, { clientX: 0, clientY: 10, buttons: 1 });
        expect(capture).not.toHaveBeenCalled();
        fireEvent.pointerMove(close, { clientX: 0, clientY: 20, buttons: 1 });
        expect(capture).toHaveBeenCalledTimes(1);
    });

    it('follows the first finger only', () => {
        const { onPress } = draw();

        pointer(heading(), 'pointerdown', 1, 0);
        pointer(heading(), 'pointerdown', 2, 200);
        pointer(heading(), 'pointerup', 2, 320, 1400);
        expect(onPress).not.toHaveBeenCalled();
        pointer(heading(), 'pointerup', 1, 120, 1400);
        expect(onPress).toHaveBeenCalledTimes(1);
    });

    it('does not close on a press that began on the step and ended on the heading', () => {
        const { onPress } = draw();

        pointer(screen.getByText('A row'), 'pointerdown', 1, 0);
        pointer(heading(), 'pointerup', 1, 120, 1400);

        expect(onPress).not.toHaveBeenCalled();
    });

    it('starts anew on the next press, when a release was lost outside the window', () => {
        const { onPress } = draw();

        pointer(heading(), 'pointerdown', 1, 500);
        // No release reaches the page. The next press replaces the old one.
        pointer(heading(), 'pointerdown', 1, 0, 2000);
        pointer(heading(), 'pointerup', 1, 120, 2400);

        expect(onPress).toHaveBeenCalledTimes(1);
    });

    it('ignores every button but the first', () => {
        const { onPress } = draw();
        const down = new MouseEvent('pointerdown', { bubbles: true, button: 2 });
        Object.defineProperty(down, 'isPrimary', { value: true });
        Object.defineProperty(down, 'pointerId', { value: 1 });

        fireEvent(heading(), down);
        pointer(heading(), 'pointerup', 1, 120, 1400);

        expect(onPress).not.toHaveBeenCalled();
    });

    it('forgets a press the system took over', () => {
        const { onPress } = draw();

        pointer(heading(), 'pointerdown', 1, 0);
        pointer(heading(), 'pointercancel', 1, 10);
        pointer(heading(), 'pointerup', 1, 120, 1400);

        expect(onPress).not.toHaveBeenCalled();
    });

    it('does not close on a pull on the rows', () => {
        const { onPress } = draw();

        drag(screen.getByText('A row'), 0, 200);
        expect(onPress).not.toHaveBeenCalled();
    });
});
