/**
 * The Start parts, the Finish question, the hint and the record of the hint on web.
 *
 * Mutation lens: drop a press, cross the question's three buttons, lose its focus, or hide a refusal, and a row fails.
 */
import { createFocusRequestStore, FocusRequestProvider } from '@commise/ui/focus-request';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FinishButtonsFilled } from '../FinishButtonsFilled.js';
import { FinishButtonsRow } from '../FinishButtonsRow.js';
import { FinishChoice } from '../FinishChoice.js';
import { FirstTimerHint } from '../FirstTimerHint.js';
import { StartButton } from '../StartButton.js';
import { StartedLine } from '../StartedLine.js';
import { TIMER_FINISH_FOCUS_ID, TIMER_STARTED_FOCUS_ID } from '../timerFocusIds.js';

afterEach(cleanup);

describe('StartButton', () => {
    it('is the button that starts, with the refusal under it only when there is one', () => {
        const onPress = vi.fn();
        const { rerender } = render(
            <StartButton label="Start 5 min" icon="timer" refusal={undefined} onPress={onPress} />,
        );

        fireEvent.click(screen.getByRole('button', { name: 'Start 5 min' }));
        expect(onPress).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole('alert')).toBeNull();
        rerender(
            <StartButton label="Start 5 min" icon="timer" refusal="You can run 10 timers at once." onPress={onPress} />,
        );
        expect(screen.getByRole('alert').textContent).toBe('You can run 10 timers at once.');
    });
});

describe('StartedLine and FirstTimerHint', () => {
    it('draw their words', () => {
        render(
            <>
                <StartedLine words="5 min timer started" spoken="5 minute timer started" icon="timer" />
                <FirstTimerHint words="Tap it below to pause or cancel." />
            </>,
        );

        expect(screen.getByText('5 min timer started')).toBeTruthy();
        expect(screen.getByText('Tap it below to pause or cancel.')).toBeTruthy();
    });
});

describe('StartedLine', () => {
    it('takes the focus when Start is gone, outside the Tab order, and is no button', () => {
        const store = createFocusRequestStore();
        render(
            <FocusRequestProvider store={store}>
                <StartedLine words="5 min timer started" spoken="5 minute timer started" icon="timer" />
            </FocusRequestProvider>,
        );

        act(() => {
            store.request(TIMER_STARTED_FOCUS_ID);
        });
        expect(document.activeElement?.getAttribute('aria-label')).toBe('5 minute timer started');
        expect(document.activeElement?.getAttribute('tabindex')).toBe('-1');
        expect(screen.queryByRole('button')).toBeNull();
    });
});

describe('the clock of Start and of its line', () => {
    const glyph = () => document.querySelector('svg')?.getAttribute('width');

    it('is the same size in both, so that nothing moves (point 10)', () => {
        render(<StartButton label="Start 5 min" icon="timer" refusal={undefined} onPress={vi.fn()} />);
        const button = glyph();
        cleanup();
        render(<StartedLine words="Timer started" spoken="5 minute timer started" icon="timer" />);

        expect(button).toBeDefined();
        expect(glyph()).toBe(button);
    });

    it('is drawn only when it is there', () => {
        render(<StartedLine words="Timer started" spoken="5 minute timer started" icon={undefined} />);

        expect(glyph()).toBeUndefined();
    });
});

describe('FinishChoice', () => {
    const buttons = () => ({
        back: { label: 'Back', onPress: vi.fn() },
        stop: { label: 'Stop all', onPress: vi.fn() },
        keep: { label: 'Keep them', onPress: vi.fn() },
    });

    it('shows the buttons it is given under its words', () => {
        render(
            <FinishChoice words="2 timers still running">
                <FinishButtonsRow {...buttons()} />
            </FinishChoice>,
        );

        expect(screen.getByRole('button', { name: 'Keep them' })).not.toBeNull();
    });

    it('takes the focus on its words', () => {
        const store = createFocusRequestStore();
        render(
            <FocusRequestProvider store={store}>
                <FinishChoice words="2 timers still running">{null}</FinishChoice>
            </FocusRequestProvider>,
        );

        act(() => {
            store.request(TIMER_FINISH_FOCUS_ID);
        });
        expect(document.activeElement).toBe(screen.getByRole('heading', { name: '2 timers still running' }));
    });

    it('draws the house focus ring on its words, not the browser’s box', () => {
        render(<FinishChoice words="2 timers still running">{null}</FinishChoice>);
        const classes = screen.getByRole('heading', { name: '2 timers still running' }).className.split(' ');

        expect(classes).toEqual(expect.arrayContaining(['rounded-sm', 'focus:outline-none', 'focus-visible:ring-2']));
    });
});

describe('the Finish question’s buttons', () => {
    const buttons = () => ({
        back: { label: 'Back', onPress: vi.fn() },
        stop: { label: 'Stop all', onPress: vi.fn() },
        keep: { label: 'Keep them', onPress: vi.fn() },
    });

    it('keeps Stop and Keep together, so that Back takes a row of its own', () => {
        render(<FinishButtonsRow {...buttons()} />);
        const pair = screen.getByRole('button', { name: 'Keep them' }).closest('[data-testid="finish-answers"]');

        expect(pair?.contains(screen.getByRole('button', { name: 'Stop all' }))).toBe(true);
        expect(pair?.contains(screen.getByRole('button', { name: 'Back' }))).toBe(false);
    });

    it('lets Back fill a row of its own, and keeps the pair at the end of its row (D190)', () => {
        render(<FinishButtonsRow {...buttons()} />);

        expect(screen.getByTestId('finish-back').className.split(' ')).toContain('grow');
        expect(screen.getByTestId('finish-answers').className.split(' ')).toEqual(
            expect.arrayContaining(['grow-[999]', 'justify-end']),
        );
    });

    it('presses each button into its own handler', () => {
        const question = buttons();
        render(<FinishButtonsRow {...question} />);

        for (const control of [question.back, question.stop, question.keep]) {
            fireEvent.click(screen.getByRole('button', { name: control.label }));
            expect(control.onPress).toHaveBeenCalledTimes(1);
        }
    });

    it('presses each filled button into its own handler', () => {
        const question = buttons();
        render(<FinishButtonsFilled {...question} />);

        for (const control of [question.back, question.stop, question.keep]) {
            fireEvent.click(screen.getByRole('button', { name: control.label }));
            expect(control.onPress).toHaveBeenCalledTimes(1);
        }
    });

    it('fills every row: Back over the whole width, and each answer its share (D219)', () => {
        render(<FinishButtonsFilled {...buttons()} />);

        for (const name of ['Back', 'Stop all', 'Keep them']) {
            expect(screen.getByRole('button', { name }).className.split(' ')).toContain('w-full');
        }

        expect(
            screen.getAllByTestId('finish-share').map((share) => share.className.split(' ').includes('grow')),
        ).toEqual([true, true]);
    });

    it.each([
        ['one row', FinishButtonsRow],
        ['filled rows', FinishButtonsFilled],
    ])('draws Back and Stop white with a shadow in %s (D219)', (_, Buttons) => {
        render(<Buttons {...buttons()} />);

        for (const name of ['Back', 'Stop all']) {
            expect(screen.getByRole('button', { name }).className.split(' ')).toContain('bg-back-fill');
        }
    });
});
