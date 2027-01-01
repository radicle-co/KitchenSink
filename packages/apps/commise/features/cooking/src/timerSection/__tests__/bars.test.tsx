/**
 * The closed section on web: the running bar, the done bar and the progress line.
 *
 * Mutation lens: lose the expanded state, name the button by its drawn words, draw the line for a screen reader, drop the
 * bell or a word the form asked for, or draw one it did not, and a row fails.
 */
import { createFocusRequestStore, FocusRequestProvider } from '@commise/ui/focus-request';
import { surfaceToneClass } from '@commise/ui/surface-tone';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { htmlElementOf } from '../../__fixtures__/htmlElementOf.js';
import { BarCountClock, BarCountWords } from '../BarCount.js';
import { DoneBar } from '../DoneBar.js';
import type { DoneBarProps, TimerBarProps } from '../sectionProps.js';
import { TimerBar } from '../TimerBar.js';
import { TIMER_SECTION_FOCUS_ID } from '../timerFocusIds.js';
import { TimerLine } from '../TimerLine.js';

afterEach(cleanup);

const running = (over: Partial<TimerBarProps> = {}): TimerBarProps => ({
    time: '3:12',
    name: 'Water',
    nameRole: 'timerName',
    nameOwnRow: false,
    pausedWord: undefined,
    children: <BarCountWords text="2 timers" ink="inkMuted" />,
    fraction: 0.25,
    side: 16,
    spoken: 'Timers. Water, 3 minutes 12 seconds left. Open.',
    onPress: vi.fn(),
    ...over,
});

const done = (over: Partial<DoneBarProps> = {}): DoneBarProps => ({
    name: 'Garlic',
    doneWord: 'done',
    lines: ['Tap to silence'],
    side: 16,
    spoken: 'Timers. Garlic done. Silence and open.',
    onPress: vi.fn(),
    ...over,
});

const bar = () => screen.getByRole('button');

describe('TimerLine', () => {
    it('is decoration, and as long as the time that is left', () => {
        const track = render(<TimerLine fraction={0.25} fill="progressFill" />).container.firstElementChild;

        expect(track?.getAttribute('aria-hidden')).toBe('true');
        expect(htmlElementOf(track?.firstElementChild ?? null).style.width).toBe('25%');
    });

    it('takes the fill it is given', () => {
        const { container } = render(<TimerLine fraction={1} fill="lineControl" />);
        const fill = htmlElementOf(container.firstElementChild?.firstElementChild ?? null);

        expect(fill.style.backgroundColor).toBe('var(--color-line-control)');
    });
});

describe('TimerBar', () => {
    it('is one closed button, named by the spoken words and pressable', () => {
        const props = running();
        render(<TimerBar {...props} />);

        expect(screen.getAllByRole('button')).toHaveLength(1);
        expect(bar().getAttribute('aria-label')).toBe(props.spoken);
        expect(bar().getAttribute('aria-expanded')).toBe('false');
        fireEvent.click(bar());
        expect(props.onPress).toHaveBeenCalledTimes(1);
    });

    it('draws the time, the name and the count', () => {
        render(<TimerBar {...running()} />);

        expect(bar().textContent).toBe('3:12Water2 timers');
    });

    it('draws the paused word after the time, and no name or count that the form left out', () => {
        render(<TimerBar {...running({ name: undefined, children: undefined, pausedWord: 'paused' })} />);

        expect(bar().textContent).toBe('3:12paused');
    });

    it('sets the name in the role the fit measured, and on its own row when asked', () => {
        render(<TimerBar {...running({ nameRole: 'body', nameOwnRow: true })} />);
        const name = screen.getByText('Water');

        expect(name.className).toContain('text-body');
        expect(name.className).toContain('basis-full');
    });

    it('keeps the name in the line otherwise', () => {
        render(<TimerBar {...running()} />);

        expect(screen.getByText('Water').className).toContain('text-timer-name');
        expect(screen.getByText('Water').className).not.toContain('basis-full');
    });

    it('takes the focus when the section closes', () => {
        const store = createFocusRequestStore();
        render(
            <FocusRequestProvider store={store}>
                <TimerBar {...running()} />
            </FocusRequestProvider>,
        );

        act(() => {
            store.request(TIMER_SECTION_FOCUS_ID);
        });
        expect(document.activeElement).toBe(bar());
    });
});

describe('DoneBar', () => {
    it('is one closed button on the amber surface, with the bell, the name and the action', () => {
        const { container } = render(<DoneBar {...done()} />);

        expect(bar().getAttribute('aria-label')).toBe('Timers. Garlic done. Silence and open.');
        expect(bar().getAttribute('aria-expanded')).toBe('false');
        expect(container.firstElementChild?.className).toContain(surfaceToneClass('ringing'));
        // The focus ring stays inside the amber, in the surface's own ring colour.
        expect(bar().className).toContain('focus-visible:ring-inset');
        expect(bar().querySelector('svg')).not.toBeNull();
        expect(bar().textContent).toBe('GarlicdoneTap to silence');
    });

    it('draws each line it is given on its own row, then the count', () => {
        render(
            <DoneBar
                {...done({
                    doneWord: undefined,
                    lines: ['2 min ago. Apple crumble', 'Tap to open'],
                    children: <BarCountClock n={2} ink="onRinging" />,
                })}
            />,
        );

        expect(screen.getByText('2 min ago. Apple crumble').textContent).toBe('2 min ago. Apple crumble');
        expect(screen.getByText('Tap to open').textContent).toBe('Tap to open');
        expect(bar().textContent).toContain('2');
    });

    it('presses once', () => {
        const props = done();
        render(<DoneBar {...props} />);

        fireEvent.click(bar());
        expect(props.onPress).toHaveBeenCalledTimes(1);
    });

    it('takes the focus when the section closes', () => {
        const store = createFocusRequestStore();
        render(
            <FocusRequestProvider store={store}>
                <DoneBar {...done()} />
            </FocusRequestProvider>,
        );

        act(() => {
            store.request(TIMER_SECTION_FOCUS_ID);
        });
        expect(document.activeElement).toBe(bar());
    });
});
