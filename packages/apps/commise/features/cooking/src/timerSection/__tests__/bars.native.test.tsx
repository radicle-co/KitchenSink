/**
 * The closed section on native: the running bar, the done bar and the progress line.
 *
 * Mutation lens: lose the expanded state, name the button by its drawn words, draw the line for a screen reader, drop the
 * bell or a word the form asked for, or draw one it did not, and a row fails.
 */
import { createFocusRequestStore, FocusRequestProvider } from '@commise/ui/focus-request';
import { role } from '@commise/ui/colors';
import { rgb } from '@commise/ui/testing/system-color-scheme';
import { render, resolvedStyle } from '@commise/ui/testing/tamagui';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { AccessibilityInfo } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { htmlElementOf } from '../../__fixtures__/htmlElementOf.js';
import { typeRole } from '@commise/ui/typography';
import { BarCountClock } from '../BarCountClock.native.js';
import { BarCountWords } from '../BarCountWords.native.js';
import { BarName } from '../BarName.native.js';
import { BarNameOwnRow } from '../BarNameOwnRow.native.js';
import { BarPaused } from '../BarPaused.native.js';
import { DoneBar } from '../DoneBar.native.js';
import type { DoneBarProps, TimerBarProps } from '../sectionProps.js';
import { TimerBar } from '../TimerBar.native.js';
import { TIMER_SECTION_FOCUS_ID } from '../timerFocusIds.js';
import { TimerLine } from '../TimerLine.native.js';

const viewport = vi.hoisted(() => ({ width: 390, height: 844 }));

// react-native-web does not implement `sendAccessibilityEvent`; the focus move is asserted as the call it makes.
vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        useWindowDimensions: () => ({ ...actual.useWindowDimensions(), ...viewport }),
        AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: vi.fn() },
    };
});

afterEach(() => {
    Object.assign(viewport, { width: 390, height: 844 });
    cleanup();
    vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mockClear();
});

const running = (over: Partial<TimerBarProps> = {}): TimerBarProps => ({
    time: '3:12',
    timeInk: 'ink',
    fill: 'progressFill',
    children: (
        <>
            <BarName name="Water" nameRole="timerName" />
            <BarCountWords text="2 timers" ink="inkMuted" />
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
    it('is hidden from the screen reader, and as long as the time that is left', () => {
        const { container } = render(<TimerLine fraction={0.25} fill="progressFill" />);
        const track = htmlElementOf(container.querySelector('div[aria-hidden="true"]'));

        expect(resolvedStyle(htmlElementOf(track.firstElementChild), 'width')).toBe('25%');
    });

    it('takes the fill it is given', () => {
        const { container } = render(<TimerLine fraction={1} fill="lineControl" />);
        const track = htmlElementOf(container.querySelector('div[aria-hidden="true"]'));

        expect(resolvedStyle(htmlElementOf(track.firstElementChild), 'backgroundColor')).toBe(role.lineControl);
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

        expect(resolvedStyle(name, 'fontSize')).toBe(`${String(typeRole.timerNameNarrow.size)}px`);
        expect(resolvedStyle(htmlElementOf(name.parentElement), 'flexBasis')).toBe('100%');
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
        expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledWith(bar(), 'focus');
    });
});

describe('DoneBar', () => {
    it('is one closed button on the amber surface, with the bell, the name and the action', () => {
        const { container } = render(<DoneBar {...done()} />);

        expect(bar().getAttribute('aria-label')).toBe('Timers. Garlic done. Silence and open.');
        expect(bar().getAttribute('aria-expanded')).toBe('false');
        const surface = htmlElementOf(
            container.querySelector('button')?.closest('[style*="background-color"]') ?? null,
        );
        const bell = htmlElementOf(bar().querySelector('[data-icon-name="bell"]'));

        expect(resolvedStyle(surface, 'backgroundColor')).toBe(rgb(role.ringing));
        expect(bell.getAttribute('data-icon-color')).toBe(role.onRingingFill);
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
        expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledWith(bar(), 'focus');
    });
});

describe('the closed section', () => {
    const style = (testId: string, property: Parameters<typeof resolvedStyle>[1]) =>
        resolvedStyle(screen.getByTestId(testId), property);

    it.each([
        ['calm', <TimerBar key="calm" {...running()} />, '0', '48px'],
        ['amber', <DoneBar key="amber" {...done()} />, '12px', '65px'],
    ])('is as high as the approved page draws the %s bar', (_name, drawn, under, row) => {
        render(drawn);

        expect(style('bar-body', 'paddingTop')).toBe('8px');
        expect(style('bar-body', 'paddingBottom')).toBe(under);
        expect(style('bar-body', 'gap')).toBe('12px');
        expect(style('bar-row', 'minHeight')).toBe(row);
    });

    it('sets the parts of one line apart by the size of the time, and "done" half as far from its name', () => {
        render(<TimerBar {...running()} />);
        expect(style('bar-row', 'columnGap')).toBe('20px');
        cleanup();
        render(<DoneBar {...done()} />);
        expect(style('bar-head', 'columnGap')).toBe('10px');
    });

    it.each([
        [390, 844, 1],
        [1280, 800, 1],
    ])('draws the grab bar at %s by %s: %s', (width, height, bars) => {
        Object.assign(viewport, { width, height });
        render(<TimerBar {...running()} />);

        expect(screen.queryAllByTestId('grab-bar')).toHaveLength(bars);
    });

    it('takes the grab bar out of the flow, above the bar, where the dock is one row', () => {
        Object.assign(viewport, { width: 844, height: 390 });
        render(<TimerBar {...running({ edges: { side: 0, above: 0, under: 0, corner: 0 } })} />);

        expect(style('grab-bar', 'position')).toBe('absolute');
        expect(style('grab-bar', 'top')).toBe('-16px');
        expect(style('bar-body', 'paddingTop')).toBe('0px');
    });

    it('takes the grab bar out of the flow on a desktop too', () => {
        Object.assign(viewport, { width: 1280, height: 800 });
        render(<TimerBar {...running({ edges: { side: 0, above: 0, under: 0, corner: 0 } })} />);

        expect(style('grab-bar', 'position')).toBe('absolute');
        expect(style('grab-bar', 'top')).toBe('-16px');
    });

    it('keeps the grab bar of an amber one-row dock in sight', () => {
        Object.assign(viewport, { width: 844, height: 390 });
        render(<DoneBar {...done({ edges: { side: 0, above: 0, under: 0, corner: 0 } })} />);

        expect(style('bar-amber', 'overflow')).toBe('visible');
        expect(style('bar-body', 'paddingBottom')).toBe('0px');
    });
});

describe('"paused" in the closed bar', () => {
    it('is said at the weight the fit measured, in the soft ink', () => {
        render(<BarPaused words="paused" />);
        const word = screen.getByText('paused');

        expect(resolvedStyle(word, 'fontFamily')).toMatch(/SemiBold|600/);
        expect(resolvedStyle(word, 'color')).toBe(role.inkSoft);
    });
});

describe('the count of a closed bar, on native', () => {
    it.each([
        ['words', <BarCountWords key="words" text="2 timers" ink="inkMuted" />, '2 timers'],
        ['clock', <BarCountClock key="clock" n={2} ink="inkMuted" />, '2'],
    ])('is a label in the muted ink, as %s', (_, count, text) => {
        render(count);
        const word = screen.getByText(text);

        expect(resolvedStyle(word, 'fontSize')).toBe(`${String(typeRole.label.size)}px`);
        expect(resolvedStyle(word, 'color')).toBe(role.inkMuted);
    });
});
