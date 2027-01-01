/**
 * The Start parts, the Finish question and the hint on native.
 *
 * Mutation lens: drop a press, cross the question's three buttons, lose its focus, or hide a refusal, and a row fails.
 */
import { render } from '@commise/ui/testing/tamagui';
import { createFocusRequestStore, FocusRequestProvider } from '@commise/ui/focus-request';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { AccessibilityInfo } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FinishQuestion } from '../FinishQuestion.native.js';
import { FirstTimerHint } from '../FirstTimerHint.native.js';
import { StartButton } from '../StartButton.native.js';
import { StartedLine } from '../StartedLine.native.js';
import { TIMER_FINISH_FOCUS_ID } from '../timerFocusIds.js';

// react-native-web does not implement `sendAccessibilityEvent`; the focus move is asserted as the call it makes.
vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: vi.fn() },
    };
});

afterEach(() => {
    cleanup();
    vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mockClear();
});

describe('StartButton', () => {
    it('is the button that starts, with the refusal under it only when there is one', () => {
        const onPress = vi.fn();
        const { rerender } = render(<StartButton label="Start 5 min" refusal={undefined} onPress={onPress} />);

        fireEvent.click(screen.getByRole('button', { name: 'Start 5 min' }));
        expect(onPress).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole('alert')).toBeNull();
        rerender(<StartButton label="Start 5 min" refusal="You can run 10 timers at once." onPress={onPress} />);
        expect(screen.getByRole('alert').textContent).toBe('You can run 10 timers at once.');
    });
});

describe('StartedLine and FirstTimerHint', () => {
    it('draw their words', () => {
        render(
            <>
                <StartedLine words="5 min timer started" />
                <FirstTimerHint words="Tap it below to pause or cancel." />
            </>,
        );

        expect(screen.getByText('5 min timer started')).toBeTruthy();
        expect(screen.getByText('Tap it below to pause or cancel.')).toBeTruthy();
    });
});

describe('FinishQuestion', () => {
    const props = () => ({
        words: '2 timers still running',
        back: { label: 'Back', onPress: vi.fn() },
        stop: { label: 'Stop all', onPress: vi.fn() },
        keep: { label: 'Keep them', onPress: vi.fn() },
    });

    it('presses each button into its own handler', () => {
        const question = props();
        render(<FinishQuestion {...question} />);

        for (const control of [question.back, question.stop, question.keep]) {
            fireEvent.click(screen.getByRole('button', { name: control.label }));
            expect(control.onPress).toHaveBeenCalledTimes(1);
        }
    });

    it('takes the focus on its words', () => {
        const store = createFocusRequestStore();
        render(
            <FocusRequestProvider store={store}>
                <FinishQuestion {...props()} />
            </FocusRequestProvider>,
        );

        act(() => {
            store.request(TIMER_FINISH_FOCUS_ID);
        });
        expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledTimes(1);
    });
});
