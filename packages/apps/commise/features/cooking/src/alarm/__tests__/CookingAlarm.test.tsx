// @vitest-environment jsdom
/**
 * The web alarm dialog. Mutation lens: Escape unmapped, a name that leaves out the headline or the overline, no focus
 * on Stop, a second announcement from the dialog, and a close that leaves focus on the page body each fail a row here.
 */
import { FOCUS_RING_CLASS } from '@commise/ui/focus-ring';
import { createFocusRequestStore, FocusRequestProvider } from '@commise/ui/focus-request';
import { Sheet } from '@commise/ui/sheet';
import { surfaceToneClass } from '@commise/ui/surface-tone';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type FC } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ALARM_FOCUS_ID } from '../../cookingFocusIds.js';
import { CookingAlarm } from '../CookingAlarm.js';
import type { CookingAlarmProps } from '../cookingAlarmProps.js';

afterEach(cleanup);

const props = (over: Partial<CookingAlarmProps> = {}): CookingAlarmProps => ({
    overline: 'Pasta timer · rang just now',
    timerName: 'Pasta timer',
    rang: 'rang just now',
    headline: '25 min timer done',
    body: 'Step 2: Roast 25 minutes.',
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

describe('CookingAlarm (web)', () => {
    it('is one alert dialog named by its headline then its overline, and described by its body', () => {
        render(<CookingAlarm {...props()} />);

        const dialog = screen.getByRole('alertdialog', {
            name: '25 min timer done Pasta timer · rang just now',
        });

        expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
        expect(dialog.getAttribute('aria-modal')).toBe('true');
        expect(document.getElementById(dialog.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
            'Step\u00a02: Roast 25 minutes.',
        );
    });

    it('describes itself with a quoted line exactly as the cook wrote it, double space kept on screen', () => {
        const quote = 'From the step: \u201cRoast  until golden.\u201d';
        render(<CookingAlarm {...props({ body: quote })} />);

        const dialog = screen.getByRole('alertdialog', { name: '25 min timer done Pasta timer · rang just now' });
        const description = document.getElementById(dialog.getAttribute('aria-describedby') ?? '');

        expect(description?.textContent).toBe(quote);
        // jsdom draws no text, so the class is what keeps the browser from collapsing the two spaces.
        expect(description?.className.split(' ')).toContain('whitespace-pre-wrap');
    });

    it('caps its height and scrolls the words and the add-time block, so Stop stays in view on a short window', () => {
        render(<CookingAlarm {...props({ rangeNote: 'It rang for 3 minutes.' })} />);

        const dialog = screen.getByRole('alertdialog');
        const words = screen.getByText('25 min timer done').closest('.overflow-y-auto');
        const more = screen
            .getAllByText('Not yet? Add time. The oven sets the pace.')
            .find((line) => line.className.includes('alarm-short:hidden'))
            ?.closest('.overflow-y-auto');
        const stop = screen.getByRole('button', { name: /Stop alarm/u });

        expect(dialog.className).toContain('max-h-[calc(100dvh-32px)]');
        expect(words).not.toBeNull();
        expect(more).not.toBeNull();
        expect(words).not.toBe(more);

        // The words region is a named, focusable region, so a keyboard can scroll it where the browser would not
        // focus it (desktop Safari). The add-time region holds focusable buttons and stays plain.
        expect(words?.getAttribute('role')).toBe('region');
        expect(words?.getAttribute('tabindex')).toBe('0');
        expect(document.getElementById(words?.getAttribute('aria-labelledby') ?? '')?.textContent).toBe(
            '25 min timer done',
        );
        expect(more?.hasAttribute('tabindex')).toBe(false);

        for (const region of [words, more]) {
            expect(region?.className).toContain('overflow-y-auto');
            expect(region?.contains(stop)).toBe(false);
        }

        // The words may shrink to nothing; the add-time region never below one button and its ring (D114).
        expect(words?.className).toContain('min-h-0');
        expect(more?.className).not.toContain('min-h-0');
        // The floor is one medium button in rem plus the ring room in px, which does not double with the text.
        expect(more?.className).toContain('min-h-[calc(2.75rem+8px)]');
        expect(more?.className).toContain('p-[4px]');
        expect(more?.className).toContain('-m-[4px]');
        expect(more?.className).toContain('scroll-p-[4px]');

        expect(words?.contains(screen.getByText('Pasta timer · rang just now'))).toBe(true);
        expect(words?.contains(screen.getByText(/Roast 25 minutes/u))).toBe(true);
        expect(words?.contains(screen.getByText('It rang for 3 minutes.'))).toBe(true);
        expect(more?.contains(screen.getByRole('button', { name: /\+ 5 min/u }))).toBe(true);
        expect(more?.contains(screen.getByRole('button', { name: /\+ 10 min/u }))).toBe(true);
    });

    it('lays out two columns when short and wide (alarm-two-column), Stop first in the actions column (D114)', () => {
        render(<CookingAlarm {...props()} />);

        const dialog = screen.getByRole('alertdialog');
        const words = screen.getByText('25 min timer done').closest('.overflow-y-auto');
        const stop = screen.getByRole('button', { name: /Stop alarm/u });
        const actions = [...dialog.children].find((child) => child.contains(stop));

        expect(dialog.className).toContain('alarm-two-column:flex-row');
        expect(actions?.contains(screen.getByRole('button', { name: /\+ 5 min/u }))).toBe(true);
        expect(actions?.contains(words)).toBe(false);
        // Stop is the first thing in the actions column, so it is the pinned one.
        expect(actions?.firstElementChild?.contains(stop)).toBe(true);
    });

    it('pins the actions column, the words region and both "Not yet?" lines to their layout classes', () => {
        render(<CookingAlarm {...props()} />);

        const stop = screen.getByRole('button', { name: /Stop alarm/u });
        const actions = [...screen.getByRole('alertdialog').children].find((child) => child.contains(stop));
        const words = screen.getByRole('region');
        const tokens = (element: Element | undefined): string[] => (element?.getAttribute('class') ?? '').split(/\s+/u);

        expect(tokens(actions)).toEqual(
            expect.arrayContaining([
                'min-h-[calc(3.25rem+16px+2.75rem+8px)]',
                'shrink-10',
                'gap-[16px]',
                'alarm-two-column:w-max',
                'alarm-two-column:flex-none',
            ]),
        );
        // The focus ring is its own token, never fused to the width class beside it.
        expect(tokens(words)).toEqual(
            expect.arrayContaining(['alarm-two-column:min-w-0', ...FOCUS_RING_CLASS.inset.split(' ')]),
        );

        for (const line of screen.getAllByText('Not yet? Add time. The oven sets the pace.')) {
            expect(tokens(line)).toEqual(expect.arrayContaining(['text-meta', 'text-inverse-ink']));
        }
    });

    it('pads the sides in px below 448 px so 200% text does not starve the buttons, and in rem from there', () => {
        render(<CookingAlarm {...props()} />);

        const { className } = screen.getByRole('alertdialog');

        expect(className).toContain('px-[16px]');
        expect(className).toContain('min-[448px]:px-6');
        expect(className).not.toMatch(/(^|\s)px-6(\s|$)/u);
        expect(className).toContain('alarm-two-column:py-[16px]');
    });

    it('shows one plus on each add button (the label has it, no icon does) and keeps + 5 min first in the source order', () => {
        render(<CookingAlarm {...props()} />);

        const five = screen.getByRole('button', { name: /\+ 5 min/u });
        const ten = screen.getByRole('button', { name: /\+ 10 min/u });

        expect(five.querySelector('svg')).toBeNull();
        expect(ten.querySelector('svg')).toBeNull();
        expect(five.compareDocumentPosition(ten) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        // DialogActions stacks the last action on top, so the pair is +10 over +5 stacked and +5 left of +10 in a row.
        const row = five.closest('[data-dialog-actions]')?.firstElementChild;

        expect(row?.className).toContain('flex-col-reverse');
        expect(row?.contains(ten)).toBe(true);
    });

    it('puts "Not yet?" at the end of the words when short, and with the add buttons when not', () => {
        render(<CookingAlarm {...props({ rangeNote: 'It rang for 3 minutes.' })} />);

        const lines = screen.getAllByText('Not yet? Add time. The oven sets the pace.');
        const inWords = lines.find((line) => line.className.includes('alarm-short:block'));
        const inActions = lines.find((line) => line.className.includes('alarm-short:hidden'));
        const words = screen.getByRole('region');

        expect(lines).toHaveLength(2);
        // One of them is drawn at a time. The short one is the last child of the words, after the range note, so the
        // DOM order is the order on screen: words, the line, Stop, +5, +10.
        expect(inWords?.className).toContain('hidden');
        expect(words.lastElementChild).toBe(inWords);

        if (inActions === undefined) {
            throw new Error('the actions copy of "Not yet?" is missing');
        }

        expect(words.contains(inActions)).toBe(false);
        expect(inActions.closest('.overflow-y-auto')?.contains(screen.getByRole('button', { name: /\+ 5 min/u }))).toBe(
            true,
        );
    });

    describe('the short order (D128): classes only, so the CSS that reads them is proven in the browser', () => {
        const full = {
            body: 'Step 2: Roast 25 minutes.',
            rangeNote: 'The recipe says 20 min to 25 min. Check it now.',
        };
        const tokens = (element: Element): string[] => element.className.split(/\s+/u);
        const orderOf = (element: Element): number =>
            Number(
                tokens(element)
                    .find((token) => token.startsWith('alarm-short:order-'))
                    ?.split('-')
                    .at(-1) ?? 0,
            );
        const wordsChildren = () => [...screen.getByRole('region').children];

        it('draws the headline, then the timer name, the words, the rang part and "Not yet?" when short', () => {
            render(<CookingAlarm {...props(full)} />);

            const drawn = wordsChildren()
                .filter((child) => !tokens(child).includes('alarm-short:hidden'))
                .sort((a, b) => orderOf(a) - orderOf(b));

            expect(drawn.map((child) => child.textContent)).toEqual([
                '25 min timer done',
                'Pasta timer',
                full.body,
                full.rangeNote,
                'rang just now',
                'Not yet? Add time. The oven sets the pace.',
            ]);
        });

        it('draws the whole overline above the headline when not short, and neither part', () => {
            render(<CookingAlarm {...props(full)} />);

            const drawn = wordsChildren().filter((child) => !tokens(child).includes('hidden'));

            expect(drawn.map((child) => child.textContent)).toEqual([
                'Pasta timer · rang just now',
                '25 min timer done',
                full.body,
                full.rangeNote,
            ]);
        });

        it('keeps the gaps a fixed 16 px when short, and 8 px between the headline and the timer name', () => {
            render(<CookingAlarm {...props(full)} />);

            expect(tokens(screen.getByRole('region'))).toEqual(
                expect.arrayContaining(['gap-4', 'alarm-short:gap-[16px]']),
            );
            expect(tokens(screen.getByText('Pasta timer'))).toContain('alarm-short:-mt-[8px]');
        });
    });

    it('draws above an open sheet, on the inverse surface, as a fixed box', () => {
        render(<CookingAlarm {...props()} />);

        const { classList } = screen.getByRole('alertdialog');

        // z-[60] is above the sheet and the snackbar host (AE14); a missing class puts the alarm behind them.
        expect(classList.contains('z-[60]')).toBe(true);
        expect(classList.contains('fixed')).toBe(true);

        for (const token of surfaceToneClass('inverse').split(' ')) {
            expect(classList.contains(token)).toBe(true);
        }
    });

    it('renders nothing for a missing body or range note: no empty description and no empty paragraph', () => {
        render(<CookingAlarm {...props({ body: undefined, rangeNote: undefined })} />);

        const words = screen.getByText('25 min timer done').closest('.overflow-y-auto');

        // The overline; the short window's timer name and rang part (display: none until short); the headline; and the
        // short window's "Not yet?" line.
        expect(words?.children).toHaveLength(5);
        expect([...(words?.children ?? [])].map((child) => child.textContent).filter((text) => text === '')).toEqual(
            [],
        );
        expect(words?.lastElementChild?.className).toContain('alarm-short:block');
    });

    it('has no aria-describedby when there is no body, so nothing points at a missing description', () => {
        render(<CookingAlarm {...props({ body: undefined })} />);

        expect(screen.getByRole('alertdialog').hasAttribute('aria-describedby')).toBe(false);
    });

    it('keeps one live region in the dialog, empty on the first ring', () => {
        render(<CookingAlarm {...props()} />);

        // The house region mounts two alert spans (it hands a repeated message to the other one); both are empty.
        const regions = within(screen.getByRole('alertdialog')).getAllByRole('alert');

        expect(regions).toHaveLength(2);
        expect(regions.map((region) => region.textContent)).toEqual(['', '']);
        expect(document.querySelectorAll('[aria-live], [role="status"]')).toHaveLength(0);
    });

    it.each([
        { name: 'with a body', announcement: '25 min timer done. Pasta timer · rang just now. Step 2: Roast.' },
        { name: 'without a body', announcement: '25 min timer done. Pasta timer · rang just now' },
    ])('says the next ring through a live region INSIDE the dialog, $name', ({ announcement }) => {
        const view = render(<CookingAlarm {...props()} />);

        view.rerender(<CookingAlarm {...props({ announcement, occurrence: 1 })} />);

        const inside = within(screen.getByRole('alertdialog')).getAllByRole('alert');

        expect(inside.map((region) => region.textContent).sort((a, b) => a.localeCompare(b))).toEqual(
            ['', announcement].sort((a, b) => a.localeCompare(b)),
        );
        expect(document.body.querySelectorAll('[role="alert"]')).toHaveLength(inside.length);
    });

    it('shows the range note only when it has one', () => {
        const view = render(<CookingAlarm {...props()} />);

        expect(screen.queryByText(/Check it now/u)).toBeNull();

        view.rerender(<CookingAlarm {...props({ rangeNote: 'The recipe says 20 min to 25 min. Check it now.' })} />);

        expect(screen.getByText('The recipe says 20 min to 25 min. Check it now.')).toBeTruthy();
    });

    it('hands the focus to the host when it opens, and takes none itself', () => {
        const onShown = vi.fn();

        render(<button type="button">Elsewhere</button>);
        const elsewhere = screen.getByRole('button', { name: 'Elsewhere' });

        elsewhere.focus();
        render(<CookingAlarm {...props({ onShown })} />);

        expect(onShown).toHaveBeenCalledTimes(1);
        // The dialog takes no focus when it opens; the host moves it through onShown (D109).
        expect(document.activeElement).toBe(elsewhere);
    });

    it('puts focus on Stop alarm when the host asks for it by its id', async () => {
        const store = createFocusRequestStore();

        render(
            <FocusRequestProvider store={store}>
                <CookingAlarm
                    {...props({
                        onShown: () => {
                            store.request(ALARM_FOCUS_ID);
                        },
                    })}
                />
            </FocusRequestProvider>,
        );

        await waitFor(() => {
            expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Stop alarm' }));
        });
    });

    it('sends stop for the Stop button and for Escape, and nothing else', async () => {
        const user = userEvent.setup();
        const onStop = vi.fn();
        const onAddFive = vi.fn();

        render(<CookingAlarm {...props({ onStop, onAddFive })} />);

        await user.click(screen.getByRole('button', { name: 'Stop alarm' }));
        await user.keyboard('{Escape}');

        expect(onStop).toHaveBeenCalledTimes(2);
        expect(onAddFive).not.toHaveBeenCalled();
    });

    it('Escape over an open sheet stops the alarm and leaves the sheet open', async () => {
        const user = userEvent.setup();
        const onStop = vi.fn();
        const onSheetOpenChange = vi.fn();

        render(
            <>
                <Sheet open onOpenChange={onSheetOpenChange} title="Ingredients" closeLabel="Close" size="full">
                    <span>Flour</span>
                </Sheet>
                <CookingAlarm {...props({ onStop })} />
            </>,
        );
        await user.keyboard('{Escape}');

        expect(onStop).toHaveBeenCalledTimes(1);
        expect(onSheetOpenChange).not.toHaveBeenCalled();
    });

    it('does not close on a press outside it', () => {
        const onStop = vi.fn();

        render(<CookingAlarm {...props({ onStop })} />);
        fireEvent.pointerDown(document.body);
        fireEvent.click(document.body);

        expect(onStop).not.toHaveBeenCalled();
    });

    it('sends +5 and +10 from their own buttons', async () => {
        const user = userEvent.setup();
        const onAddFive = vi.fn();
        const onAddTen = vi.fn();

        render(<CookingAlarm {...props({ onAddFive, onAddTen })} />);
        await user.click(screen.getByRole('button', { name: '+ 5 min' }));
        await user.click(screen.getByRole('button', { name: '+ 10 min' }));

        expect(onAddFive).toHaveBeenCalledTimes(1);
        expect(onAddTen).toHaveBeenCalledTimes(1);
    });

    describe('when it closes', () => {
        // `hideRing`: the control that opened the alarm leaves the page as the alarm opens, as a timer row does.
        const Host: FC<{ readonly onFocusLost: () => void; readonly hideRing: boolean }> = ({
            onFocusLost,
            hideRing,
        }) => {
            const [open, setOpen] = useState(false);

            return (
                <>
                    {open && hideRing ? null : (
                        <button
                            type="button"
                            onClick={() => {
                                setOpen(true);
                            }}
                        >
                            Ring
                        </button>
                    )}
                    {open ? (
                        <CookingAlarm
                            {...props({
                                onFocusLost,
                                onStop: () => {
                                    setOpen(false);
                                },
                            })}
                        />
                    ) : null}
                </>
            );
        };

        it('returns focus to the control the cook was on, and does not report it lost', async () => {
            const user = userEvent.setup();
            const onFocusLost = vi.fn();

            render(<Host onFocusLost={onFocusLost} hideRing={false} />);
            await user.click(screen.getByRole('button', { name: 'Ring' }));
            await user.click(screen.getByRole('button', { name: 'Stop alarm' }));

            await waitFor(() => {
                expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Ring' }));
            });
            expect(onFocusLost).not.toHaveBeenCalled();
        });

        it('reports focus lost when the control the cook was on is gone', async () => {
            const user = userEvent.setup();
            const onFocusLost = vi.fn();

            render(<Host onFocusLost={onFocusLost} hideRing />);

            await user.click(screen.getByRole('button', { name: 'Ring' }));
            await user.click(screen.getByRole('button', { name: 'Stop alarm' }));

            await waitFor(() => {
                expect(onFocusLost).toHaveBeenCalledTimes(1);
            });
        });
    });
});
