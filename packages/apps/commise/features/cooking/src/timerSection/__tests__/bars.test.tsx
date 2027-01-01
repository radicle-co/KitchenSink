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
import { BarCountClock } from '../BarCountClock.js';
import { BarCountWords } from '../BarCountWords.js';
import { BarName } from '../BarName.js';
import { BarNameOwnRow } from '../BarNameOwnRow.js';
import { BarPaused } from '../BarPaused.js';
import { DoneBar } from '../DoneBar.js';
import type { DoneBarProps, TimerBarProps } from '../sectionProps.js';
import { TimerBar } from '../TimerBar.js';
import { TIMER_SECTION_FOCUS_ID } from '../timerFocusIds.js';
import { TimerLine } from '../TimerLine.js';

afterEach(cleanup);

const running = (over: Partial<TimerBarProps> = {}): TimerBarProps => ({
    time: '3:12',
    timeInk: 'ink',
    fill: 'progressFill',
    children: (
        <>
            <BarName name="Water" nameRole="timerName" />
            <BarCountWords text="2 timers" ink="inkSoft" />
        </>
    ),
    fraction: 0.25,
    edges: { side: 16, above: 8, under: 12, corner: 24 },
    spoken: 'Timers. Water, 3 minutes 12 seconds left. Open.',
    onPress: vi.fn(),
    ...over,
});

const done = (over: Partial<DoneBarProps> = {}): DoneBarProps => ({
    name: 'Garlic',
    nameRole: 'timerFigure',
    doneWord: 'done',
    lines: ['Tap to silence'],
    edges: { side: 16, above: 8, under: 12, corner: 24 },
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

    it('draws what it is given after the time', () => {
        render(<TimerBar {...running({ children: <BarPaused words="paused" /> })} />);

        expect(bar().textContent).toBe('3:12paused');
    });

    it('sets a name in the role the fit measured, and one on its own row across the bar', () => {
        render(<BarNameOwnRow name="Water" nameRole="timerNameNarrow" />);
        const name = screen.getByText('Water');

        expect(name.className).toContain('text-timer-name-narrow');
        expect(name.className).toContain('basis-full');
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

        // The bell is amber on its dark circle (D219).
        expect(bar().querySelector('svg')?.parentElement?.classList.contains('text-ringing')).toBe(true);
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

describe('the words of a closed bar', () => {
    it('draws the time in figures of one width', () => {
        render(<TimerBar {...running()} />);

        expect(screen.getByText('3:12').className.split(' ')).toEqual(
            expect.arrayContaining(['tabular-nums', 'lining-nums']),
        );
    });

    it('says "paused" at the weight the fit measured, in the soft ink', () => {
        render(<BarPaused words="paused" />);

        expect(screen.getByText('paused').className.split(' ')).toEqual(['text-body-strong', 'text-ink-soft']);
    });
});

describe('the count of a closed bar', () => {
    it.each([
        ['words', <BarCountWords key="words" text="2 timers" ink="inkSoft" />, '2 timers'],
        ['clock', <BarCountClock key="clock" n={2} ink="inkSoft" />, '2'],
    ])('is a semibold caption at the end of the bar, as %s', (_, count, text) => {
        render(count);

        expect(screen.getByText(text).className.split(' ')).toEqual(
            expect.arrayContaining(['ms-auto', 'text-caption', 'font-semibold', 'text-ink-soft']),
        );
    });
});
