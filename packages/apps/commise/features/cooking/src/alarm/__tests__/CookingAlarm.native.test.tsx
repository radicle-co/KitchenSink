/**
 * The phone alarm dialog (rendered through react-native-web). Mutation lens: a dismiss that closes it (Android Back, the
 * VoiceOver escape), a missing `onShow`, a name that leaves out the headline or the overline, and a button wired to the
 * wrong command each fail a row here.
 */
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createFocusRequestStore, FocusRequestProvider } from '@commise/ui/focus-request';
import { AccessibilityInfo } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ALARM_FOCUS_ID } from '../../cookingFocusIds.js';

import { render, resolvedColour } from '@commise/ui/testing/tamagui';

import { CookingAlarm } from '../CookingAlarm.native.js';
import type { CookingAlarmProps } from '../cookingAlarmProps.js';

const windowSize = vi.hoisted(() => ({ width: 390, height: 844, fontScale: 1 }));

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        useWindowDimensions: () => ({ ...actual.useWindowDimensions(), ...windowSize }),
        AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: vi.fn() },
    };
});

afterEach(() => {
    cleanup();
    Object.assign(windowSize, { width: 390, height: 844, fontScale: 1 });
    vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mockClear();
});

const props = (over: Partial<CookingAlarmProps> = {}): CookingAlarmProps => ({
    overline: 'Pasta timer · rang just now',
    timerName: 'Pasta timer',
    rang: 'rang just now',
    headline: '25 min timer done',
    body: 'Step 2: Roast 25 minutes.',
    rangeNote: undefined,
    notYet: 'Not yet? Add time. The oven sets the pace.',
    stopLabel: 'Stop alarm',
    add5Label: '+ 5 min',
    add10Label: '+ 10 min',
    onStop: vi.fn(),
    onAddFive: vi.fn(),
    onAddTen: vi.fn(),
    onShown: vi.fn(),
    onFocusLost: vi.fn(),
    announcement: '',
    groupLabel: '25 min timer done. Pasta timer · rang just now. Step 2: Roast 25 minutes',
    occurrence: 0,
    ...over,
});

describe('CookingAlarm (native)', () => {
    it('is one labelled surface named by its headline then its overline, with its words inside', () => {
        render(<CookingAlarm {...props({ rangeNote: 'The recipe says 20 min to 25 min. Check it now.' })} />);

        expect(screen.getByLabelText('25 min timer done. Pasta timer · rang just now')).toBeTruthy();
        expect(screen.getByText('Step 2: Roast 25 minutes.')).toBeTruthy();
        expect(screen.getByText('The recipe says 20 min to 25 min. Check it now.')).toBeTruthy();
        expect(screen.getByText('Not yet? Add time. The oven sets the pace.')).toBeTruthy();
    });

    it('leaves out the body and the range note when there are none', () => {
        render(<CookingAlarm {...props({ body: undefined, rangeNote: undefined, groupLabel: 'group' })} />);

        expect(screen.queryByText(/Step/u)).toBeNull();
        expect(screen.queryByText(/Check it now/u)).toBeNull();
        // The overline and the headline only: a missing body or range note leaves no empty Text behind.
        expect(screen.getByLabelText('group').children).toHaveLength(2);
    });

    it('tells its host when it is shown', () => {
        const onShown = vi.fn();

        render(<CookingAlarm {...props({ onShown })} />);

        expect(onShown).toHaveBeenCalledTimes(1);
    });

    it('does nothing for a dismiss: Android Back and the VoiceOver escape leave the alarm open', async () => {
        const user = userEvent.setup();
        const onStop = vi.fn();

        render(<CookingAlarm {...props({ onStop })} />);

        // react-native-web wires Escape only after the entrance animation ends (as the sheet's own test does).
        const sheet = document.body.lastElementChild?.firstElementChild;

        if (sheet === null || sheet === undefined) {
            throw new Error('the sheet did not render');
        }

        fireEvent.animationEnd(sheet);
        await user.keyboard('{Escape}');

        expect(onStop).not.toHaveBeenCalled();
        expect(screen.getByText('25 min timer done')).toBeTruthy();
    });

    it('sends each button to its own command', async () => {
        const user = userEvent.setup();
        const onStop = vi.fn();
        const onAddFive = vi.fn();
        const onAddTen = vi.fn();

        render(<CookingAlarm {...props({ onStop, onAddFive, onAddTen })} />);
        await user.click(screen.getByRole('button', { name: 'Stop alarm' }));
        await user.click(screen.getByRole('button', { name: '+ 5 min' }));
        await user.click(screen.getByRole('button', { name: '+ 10 min' }));

        expect(onStop).toHaveBeenCalledTimes(1);
        expect(onAddFive).toHaveBeenCalledTimes(1);
        expect(onAddTen).toHaveBeenCalledTimes(1);
    });

    it('tells its host once, with its latest callback, when it has gone; not while it stays up', () => {
        const first = vi.fn();
        const latest = vi.fn();
        const view = render(<CookingAlarm {...props({ onFocusLost: first })} />);

        view.rerender(<CookingAlarm {...props({ onFocusLost: latest, headline: 'The next timer is done' })} />);

        expect(first).not.toHaveBeenCalled();
        expect(latest).not.toHaveBeenCalled();

        view.unmount();

        expect(first).not.toHaveBeenCalled();
        expect(latest).toHaveBeenCalledTimes(1);
    });

    const GROUP = '25 min timer done. Pasta timer · rang just now. Step 2: Roast 25 minutes. Check it now';

    it("reads its words as ONE group named by the host's label, with no button role, then Stop alarm", () => {
        render(<CookingAlarm {...props({ groupLabel: GROUP })} />);

        const group = screen.getByLabelText(GROUP);

        expect(group.getAttribute('role')).not.toBe('button');
        expect(group.textContent).toContain('Step 2: Roast 25 minutes.');
        expect(screen.getByRole('button', { name: 'Stop alarm' })).toBeTruthy();
    });

    it('shows a quoted line exactly as the cook wrote it, inside the reading group, double space kept', () => {
        const quote = 'From the step: \u201cRoast  until golden.\u201d';
        render(<CookingAlarm {...props({ body: quote, groupLabel: GROUP })} />);

        expect(screen.getByLabelText(GROUP).textContent).toContain(quote);
    });

    it('moves the reading cursor onto the group once for each next ring, and not for a re-render of the same one', () => {
        const onShown = vi.fn();
        const view = render(<CookingAlarm {...props({ onShown, groupLabel: GROUP })} />);

        vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mockClear();
        view.rerender(<CookingAlarm {...props({ onShown, groupLabel: GROUP })} />);

        expect(AccessibilityInfo.sendAccessibilityEvent).not.toHaveBeenCalled();

        view.rerender(
            <CookingAlarm {...props({ onShown, groupLabel: GROUP, occurrence: 1, headline: 'Next timer done' })} />,
        );

        expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledTimes(1);
        expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledWith(screen.getByLabelText(GROUP), 'focus');
        // The host hears of the shown dialog once, when the window shows; a next ring does not ask again.
        expect(onShown).toHaveBeenCalledTimes(1);
    });

    it('draws the add buttons with page ink on their paper pill, not the inverse sheet ink', () => {
        render(<CookingAlarm {...props()} />);

        // `role.ink` is #171B20 and the inverse ink is white: a white label on the white pill is unreadable.
        expect(resolvedColour(screen.getByText('+ 5 min'), 'color')).toBe('rgb(23, 27, 32)');
        expect(resolvedColour(screen.getByText('+ 10 min'), 'color')).toBe('rgb(23, 27, 32)');
    });

    it('moves the reading cursor onto the group when the alarm is requested, not onto Stop', () => {
        const store = createFocusRequestStore();

        render(
            <FocusRequestProvider store={store}>
                <CookingAlarm {...props({ groupLabel: GROUP })} />
            </FocusRequestProvider>,
        );
        vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mockClear();

        act(() => {
            store.request(ALARM_FOCUS_ID);
        });

        expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledTimes(1);
        expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledWith(screen.getByLabelText(GROUP), 'focus');
        // Native reports no keyboard focus, so the host's store records none.
        expect(store.focusedId()).toBeNull();
    });

    describe('the layout is a state of the window (D114)', () => {
        const before = (first: Element, second: Element) =>
            Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
        const stop = () => screen.getByRole('button', { name: 'Stop alarm' });
        const words = () => screen.getByTestId('alarm-words');

        it('portrait: the words scroll, and Stop alarm and the add buttons sit below them, outside any scroll', () => {
            render(<CookingAlarm {...props({ groupLabel: 'group' })} />);

            expect(words().contains(screen.getByLabelText('group'))).toBe(true);
            expect(screen.queryByTestId('alarm-more')).toBeNull();
            expect(words().contains(stop())).toBe(false);
            expect(words().contains(screen.getByRole('button', { name: '+ 5 min' }))).toBe(false);
            expect(before(words(), stop())).toBe(true);
            expect(before(stop(), screen.getByRole('button', { name: '+ 5 min' }))).toBe(true);
            // Stop alarm is the first control after the group.
            expect(screen.getAllByRole('button')[0]).toBe(stop());
        });

        it.each([
            ['portrait', { width: 390, height: 844 }],
            ['landscape', { width: 844, height: 390 }],
        ])(
            '%s: + 5 min comes before + 10 min in the focus order, and the stacked pair has + 10 min on top',
            (_name, size) => {
                Object.assign(windowSize, size);
                render(<CookingAlarm {...props({ groupLabel: 'group' })} />);

                const five = screen.getByRole('button', { name: '+ 5 min' });
                const ten = screen.getByRole('button', { name: '+ 10 min' });

                expect(before(five, ten)).toBe(true);

                // Both sit in DialogActions' stack, which puts the last action on top, like every footer.
                let stack: HTMLElement | null = five;

                while (stack !== null && !stack.contains(ten)) {
                    stack = stack.parentElement;
                }

                if (stack === null) {
                    throw new Error('+ 5 min and + 10 min share no stack');
                }

                expect(getComputedStyle(stack).flexDirection).toBe('column-reverse');
            },
        );

        it('a wide window that is tall enough stays one column; the same window at 200% text splits (D123)', () => {
            Object.assign(windowSize, { width: 1280, height: 800, fontScale: 1 });
            const view = render(<CookingAlarm {...props({ groupLabel: 'group' })} />);

            expect(screen.queryByTestId('alarm-more')).toBeNull();

            view.unmount();
            Object.assign(windowSize, { fontScale: 2 });
            render(<CookingAlarm {...props({ groupLabel: 'group' })} />);

            expect(screen.getByTestId('alarm-more')).toBeTruthy();
        });

        it.each([
            ['portrait at the default text size', { width: 390, height: 844, fontScale: 1 }, false],
            ['portrait at 200% text on a small phone', { width: 320, height: 568, fontScale: 2 }, true],
            ['landscape', { width: 844, height: 390, fontScale: 1 }, true],
            [
                'a large phone held sideways, under 30rem tall but 40rem wide',
                { width: 932, height: 430, fontScale: 1 },
                false,
            ],
        ])('%s: "Not yet?" is inside the words scroll only when short (D123)', (_name, size, short) => {
            Object.assign(windowSize, size);
            render(<CookingAlarm {...props({ groupLabel: 'group' })} />);

            const line = screen.getByText('Not yet? Add time. The oven sets the pace.');

            expect(words().contains(line)).toBe(short);
            // Not part of the group the cursor reads (D113): the group stays the words alone.
            expect(screen.getByLabelText('group').contains(line)).toBe(false);
            // DOM order is screen order: the line, then Stop, then the add buttons.
            expect(before(line, stop())).toBe(short);
        });

        it.each([
            ['a zoomed small phone at 200% text', { width: 320, height: 568, fontScale: 2 }],
            ['a 390x844 phone at 200% text', { width: 390, height: 844, fontScale: 2 }],
            ['landscape', { width: 844, height: 390, fontScale: 1 }],
        ])(
            'short (%s): headline, timer name, body, range note, rang part, inside the one named group',
            (_name, size) => {
                Object.assign(windowSize, size);
                render(<CookingAlarm {...props({ rangeNote: 'Check it now.', groupLabel: GROUP })} />);

                const group = screen.getByLabelText(GROUP);
                const drawn = [
                    '25 min timer done',
                    'Pasta timer',
                    'Step 2: Roast 25 minutes.',
                    'Check it now.',
                    'rang just now',
                ].map((text) => screen.getByText(text));

                for (const [index, element] of drawn.entries()) {
                    expect(group.contains(element)).toBe(true);
                    expect(index === 0 || before(drawn[index - 1], element)).toBe(true);
                }

                expect(screen.queryByText('Pasta timer · rang just now')).toBeNull();
                // One title block: the headline and the name are closer together than the words around them.
                const title = drawn[0]?.parentElement;

                expect(title).toBe(drawn[1]?.parentElement);
                expect(title).not.toBe(group);
                expect(getComputedStyle(title as HTMLElement).gap).toBe('var(--t-space-2)');
                expect(screen.getByLabelText('25 min timer done. Pasta timer · rang just now')).toBeTruthy();
            },
        );

        it('not short (390x844 at the default text size): the whole overline is first, and neither part is drawn', () => {
            render(<CookingAlarm {...props({ groupLabel: GROUP })} />);

            expect(before(screen.getByText('Pasta timer · rang just now'), screen.getByText('25 min timer done'))).toBe(
                true,
            );
            expect(screen.queryByText('Pasta timer')).toBeNull();
            expect(screen.queryByText('rang just now')).toBeNull();
        });

        it('a square window is one column, not two: only a window wider than tall splits', () => {
            Object.assign(windowSize, { width: 600, height: 600 });
            render(<CookingAlarm {...props({ groupLabel: 'group' })} />);

            expect(screen.queryByTestId('alarm-more')).toBeNull();
        });

        it('landscape: the words scroll on the start side; Stop alarm comes first on the end side, outside any scroll', () => {
            Object.assign(windowSize, { width: 844, height: 390 });
            render(<CookingAlarm {...props({ groupLabel: 'group' })} />);

            const more = screen.getByTestId('alarm-more');

            expect(words().contains(screen.getByLabelText('group'))).toBe(true);
            expect(words().contains(stop())).toBe(false);
            expect(more.contains(stop())).toBe(false);
            expect(more.contains(screen.getByRole('button', { name: '+ 5 min' }))).toBe(true);
            expect(before(words(), stop())).toBe(true);
            expect(before(stop(), more)).toBe(true);
        });
    });
});
