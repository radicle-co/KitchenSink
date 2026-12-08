/**
 * The three native timer rows (decisions/0138). Mutation lens: a wrong glyph or order fails the per-row rows; a frame
 * that is one accessible element hides its buttons and fails the frame row; two 48 dp frames that overlap fail the gap
 * row; an action whose `focusId` is not passed on fails the focus row.
 */
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { AccessibilityInfo } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return { ...actual, AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: vi.fn() } };
});

import { createFocusRequestStore } from '../../focusRequest/focusRequestStore.js';
import { FocusRequestProvider } from '../../focusRequest/FocusRequestProvider.js';
import { withPlatformOs } from '../../testing/platformOs.native.js';
import { present } from '../../testing/present.js';
import { renderWithTamagui, resolvedStyle } from '../../testing/tamaguiTesting.native.js';
import { CookingTimerSummary } from '../CookingTimerSummary.native.js';
import { DoneTimerRow } from '../DoneTimerRow.native.js';
import { PausedTimerRow } from '../PausedTimerRow.native.js';
import { RunningTimerRow } from '../RunningTimerRow.native.js';

afterEach(() => {
    cleanup();
    vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mockClear();
});

const body = (
    <CookingTimerSummary figure="4:30" meta="Roast, step 4" accessibilityLabel="Roast, 4 minutes 30 seconds left" />
);
const action = (label: string, onPress = vi.fn<() => void>()) => ({ label, onPress, focusId: `id:${label}` });
const glyphName = (name: string): string | undefined =>
    screen.getByRole('button', { name }).querySelector<HTMLElement>('[data-commise-stub="icon"]')?.dataset['iconName'];

describe('the native timer rows', () => {
    it('running: Pause then Cancel, each pressing its own callback once', () => {
        const pause = vi.fn<() => void>();
        const cancel = vi.fn<() => void>();
        renderWithTamagui(
            <RunningTimerRow pause={action('Pause Roast timer', pause)} cancel={action('Cancel Roast timer', cancel)}>
                {body}
            </RunningTimerRow>,
            'light',
            1,
        );

        expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
            'Pause Roast timer',
            'Cancel Roast timer',
        ]);
        expect(glyphName('Pause Roast timer')).toBe('pause');
        expect(glyphName('Cancel Roast timer')).toBe('x');

        fireEvent.click(screen.getByRole('button', { name: 'Pause Roast timer' }));

        expect(pause).toHaveBeenCalledTimes(1);
        expect(cancel).not.toHaveBeenCalled();
    });

    it('paused: Resume then Cancel', () => {
        const resume = vi.fn<() => void>();
        renderWithTamagui(
            <PausedTimerRow resume={action('Resume Roast timer', resume)} cancel={action('Cancel Roast timer')}>
                {body}
            </PausedTimerRow>,
            'light',
            1,
        );

        expect(glyphName('Resume Roast timer')).toBe('play');

        fireEvent.click(screen.getByRole('button', { name: 'Resume Roast timer' }));

        expect(resume).toHaveBeenCalledTimes(1);
    });

    it('done: one Stop and no Cancel', () => {
        const stop = vi.fn<() => void>();
        renderWithTamagui(<DoneTimerRow stop={action('Stop Roast timer', stop)}>{body}</DoneTimerRow>, 'light', 1);

        expect(screen.getAllByRole('button')).toHaveLength(1);
        expect(glyphName('Stop Roast timer')).toBe('x');

        fireEvent.click(screen.getByRole('button', { name: 'Stop Roast timer' }));

        expect(stop).toHaveBeenCalledTimes(1);
    });

    it('the frame is not one accessible element and not a live region', () => {
        const { container } = renderWithTamagui(
            <RunningTimerRow pause={action('Pause')} cancel={action('Cancel')}>
                {body}
            </RunningTimerRow>,
            'light',
            1,
        );
        const row = container.querySelector('[name="TimerRowFrame"]');

        expect(screen.getAllByRole('button')).toHaveLength(2);
        expect(container.querySelector('[aria-live]')).toBeNull();
        expect(row?.getAttribute('aria-label')).toBeNull();
        expect(row?.getAttribute('role')).toBeNull();
    });

    it.each([
        ['ios', 44, '8px'],
        ['android', 48, '4px'],
    ] as const)('keeps the two actions apart on %s: %i dp frames and a %s gap', (os, frame, gap) => {
        const { container } = withPlatformOs(os, () =>
            renderWithTamagui(
                <RunningTimerRow pause={action('Pause')} cancel={action('Cancel')}>
                    {body}
                </RunningTimerRow>,
                'light',
                1,
            ),
        );
        const widths = screen
            .getAllByRole('button')
            .map((b) => parseFloat(getComputedStyle(present(b.firstElementChild, 'the frame')).width));

        expect(widths).toEqual([frame, frame]);
        expect(resolvedStyle(present(container.querySelector('[name="TimerRowFrame"]'), 'the row'), 'gap')).toBe(gap);
    });

    it("an action's focusId takes a request on its own button only", () => {
        const store = createFocusRequestStore();
        renderWithTamagui(
            <FocusRequestProvider store={store}>
                <RunningTimerRow
                    pause={{ ...action('Pause Roast timer'), focusId: 'pause' }}
                    cancel={{ ...action('Cancel Roast timer'), focusId: 'cancel' }}
                >
                    {body}
                </RunningTimerRow>
            </FocusRequestProvider>,
            'light',
            1,
        );

        act(() => {
            store.request('cancel');
        });

        expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledTimes(1);
        expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledWith(
            screen.getByRole('button', { name: 'Cancel Roast timer' }),
            'focus',
        );
    });

    it.each([
        ['running Pause', 'Pause Roast timer'],
        ['running Cancel', 'Cancel Roast timer'],
        ['paused Resume', 'Resume Roast timer'],
        ['paused Cancel', 'Cancel Roast timer'],
        ['done Stop', 'Stop Roast timer'],
    ])('%s takes the screen-reader cursor on a request for its own focusId', (which, name) => {
        const store = createFocusRequestStore();
        const own = (label: string) => ({ ...action(label), focusId: `focus:${which}:${label}` });
        const rows = {
            'running Pause': (
                <RunningTimerRow pause={own('Pause Roast timer')} cancel={own('Cancel Roast timer')}>
                    {body}
                </RunningTimerRow>
            ),
            'running Cancel': (
                <RunningTimerRow pause={own('Pause Roast timer')} cancel={own('Cancel Roast timer')}>
                    {body}
                </RunningTimerRow>
            ),
            'paused Resume': (
                <PausedTimerRow resume={own('Resume Roast timer')} cancel={own('Cancel Roast timer')}>
                    {body}
                </PausedTimerRow>
            ),
            'paused Cancel': (
                <PausedTimerRow resume={own('Resume Roast timer')} cancel={own('Cancel Roast timer')}>
                    {body}
                </PausedTimerRow>
            ),
            'done Stop': <DoneTimerRow stop={own('Stop Roast timer')}>{body}</DoneTimerRow>,
        } as const;
        renderWithTamagui(
            <FocusRequestProvider store={store}>{rows[which as keyof typeof rows]}</FocusRequestProvider>,
            'light',
            1,
        );

        act(() => {
            store.request(`focus:${which}:${name}`);
        });

        expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledTimes(1);
        expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledWith(
            screen.getByRole('button', { name }),
            'focus',
        );
    });
});
