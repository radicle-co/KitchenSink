/**
 * The now step's parts on native: the step's words, its ticked lines and its number.
 *
 * Mutation lens: draw the whole line in the accent, give a one-line step a tick, lose the checked state, shrink a line
 * that is not current to nothing, or draw the number where the room has none, and a row fails.
 */
import { createFocusRequestStore, FocusRequestProvider } from '@commise/ui/focus-request';
import { nativeTokens } from '@commise/ui/native';
import { render, resolvedStyle } from '@commise/ui/testing/tamagui';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { AccessibilityInfo } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

const viewport = vi.hoisted(() => ({ width: 390 }));

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        useWindowDimensions: () => ({ ...actual.useWindowDimensions(), width: viewport.width, height: 844 }),
        AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: vi.fn() },
    };
});

import { COOKING_STEP_FOCUS_ID } from '../../cookingFocusIds.js';
import { NowStep } from '../NowStep.native.js';
import { NowStepLine } from '../NowStepLine.native.js';
import { NowStepText } from '../NowStepText.native.js';
import type { NowLine } from '../pageView.js';

afterEach(() => {
    cleanup();
    viewport.width = 390;
    vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mockClear();
});

const LINE: NowLine = {
    text: 'Cook for 5 min.',
    ticked: false,
    current: true,
    focus: true,
    time: { start: 9, end: 14 },
};

const sizeOf = (text: string): string => resolvedStyle(screen.getByText(text), 'fontSize');

describe('NowStepText', () => {
    it('draws the words whole in the step face, only the time in the accent', () => {
        const { container } = render(<NowStepText stepCount={6} line={LINE} />);

        expect(container.textContent).toBe('Cook for 5 min.');
        expect(resolvedStyle(screen.getByText('5 min'), 'color')).not.toBe(
            resolvedStyle(screen.getByText('5 min').parentElement ?? document.body, 'color'),
        );
        expect(sizeOf('5 min')).toBe(`${String(nativeTokens.type.stepText.fontSize)}px`);
        expect(screen.queryByRole('checkbox')).toBeNull();
    });
});

describe('NowStepText, a word wider than the room', () => {
    it('breaks at a marked point', () => {
        viewport.width = 160;
        const { container } = render(
            <NowStepText stepCount={6} line={{ ...LINE, text: 'Incomprehensibilities.', time: undefined }} />,
        );

        expect(container.textContent).toContain('\u00ad');
        // The screen reader hears the cook's words, not the drawn ones.
        expect(container.querySelector('[aria-label]')?.getAttribute('aria-label')).toBe('Incomprehensibilities.');
    });
});

describe('NowStepLine', () => {
    it('is a checkbox named by its words that reports its state and its press', () => {
        const onToggle = vi.fn();
        render(<NowStepLine stepCount={6} line={LINE} onToggle={onToggle} />);
        const box = screen.getByRole('checkbox', { name: LINE.text });

        expect(box.getAttribute('aria-checked')).toBe('false');
        fireEvent.click(box);
        expect(onToggle).toHaveBeenCalledTimes(1);
    });

    it('pulls its box into the number’s margin, in a column that holds the box', () => {
        render(<NowStepLine stepCount={6} line={LINE} onToggle={vi.fn()} />);
        const all = [...screen.getByRole('checkbox').querySelectorAll('div')];

        expect(all.map((node) => resolvedStyle(node, 'marginInlineStart'))).toContain('-32px');
        expect(all.map((node) => resolvedStyle(node, 'width'))).toContain('24px');
    });

    it('is muted while it is not current', () => {
        render(<NowStepLine stepCount={6} line={{ ...LINE, current: false, focus: false }} onToggle={vi.fn()} />);
        render(
            <NowStepLine
                stepCount={6}
                line={{ text: 'Now.', ticked: false, current: true, focus: true, time: undefined }}
                onToggle={vi.fn()}
            />,
        );

        expect(resolvedStyle(screen.getByText('5 min').parentElement ?? document.body, 'color')).not.toBe(
            resolvedStyle(screen.getByText('Now.'), 'color'),
        );
    });

    it('is body sized when it is not current, and keeps its words in a narrow room', () => {
        viewport.width = 160;
        render(
            <NowStepLine
                stepCount={6}
                line={{ text: 'Salt it.', ticked: true, current: false, focus: false, time: undefined }}
                onToggle={vi.fn()}
            />,
        );

        expect(screen.getByRole('checkbox').getAttribute('aria-checked')).toBe('true');
        expect(sizeOf('Salt it.')).toBe(`${String(nativeTokens.type.body.fontSize)}px`);
    });
});

describe('NowStep', () => {
    it('names its region and draws the number above its children', () => {
        render(
            <NowStep stepCount={6} label="Step 4 of 6" number={4}>
                words
            </NowStep>,
        );

        expect(screen.getByRole('region', { name: 'Step 4 of 6' }).textContent).toBe('4words');
    });

    it('draws no number where it is handed none, as for a step of several lines', () => {
        render(
            <NowStep stepCount={6} label="Step 4 of 6">
                words
            </NowStep>,
        );

        expect(screen.getByRole('region').textContent).toBe('words');
    });

    it('pads as the picture does from the edge of the page', () => {
        render(
            <NowStep stepCount={6} label="Step 4 of 6" number={4}>
                words
            </NowStep>,
        );

        expect(resolvedStyle(screen.getByRole('region'), 'paddingInlineStart')).toBe('48px');
    });

    it.each([
        ['a phone', 390, 6, '16px', '48px'],
        ['a phone and twelve steps', 390, 12, '16px', '60px'],
        ['a tablet', 820, 6, '0px', '40px'],
        ['a desktop', 1280, 6, '32px', '80px'],
    ] as const)('stands its number where the picture does on %s', (_name, width, stepCount, number, pad) => {
        viewport.width = width;
        render(
            <NowStep stepCount={stepCount} label="Step 4" number={4}>
                words
            </NowStep>,
        );

        expect(resolvedStyle(screen.getByText('4').parentElement ?? document.body, 'insetInlineStart')).toBe(number);
        expect(resolvedStyle(screen.getByRole('region'), 'paddingInlineStart')).toBe(pad);
    });

    it('draws no number where the room has none', () => {
        viewport.width = 220;
        render(
            <NowStep stepCount={6} label="Step 4 of 6" number={4}>
                words
            </NowStep>,
        );

        expect(screen.getByRole('region').textContent).toBe('words');
    });
});

describe('the step the screen reader moves to after a move', () => {
    const movesFor = (part: ReactElement): number => {
        const store = createFocusRequestStore();
        render(<FocusRequestProvider store={store}>{part}</FocusRequestProvider>);

        act(() => {
            store.request(COOKING_STEP_FOCUS_ID);
        });

        return vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mock.calls.length;
    };

    it('is the words of a one-line step', () => {
        expect(movesFor(<NowStepText stepCount={6} line={LINE} />)).toBe(1);
    });

    it('is the line marked for focus in a longer step, and no other, drawn large or not', () => {
        expect(
            movesFor(
                <>
                    <NowStepLine
                        stepCount={6}
                        line={{ ...LINE, current: false, focus: false, text: 'Before.' }}
                        onToggle={vi.fn()}
                    />
                    <NowStepLine stepCount={6} line={{ ...LINE, current: false }} onToggle={vi.fn()} />
                </>,
            ),
        ).toBe(1);
    });
});

describe('the screen reader and the step', () => {
    it('lands on the node that is the checkbox', () => {
        const store = createFocusRequestStore();
        render(
            <FocusRequestProvider store={store}>
                <NowStepLine stepCount={6} line={LINE} onToggle={vi.fn()} />
            </FocusRequestProvider>,
        );

        act(() => {
            store.request(COOKING_STEP_FOCUS_ID);
        });

        expect(vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mock.calls[0]?.[0]).toBe(
            screen.getByRole('checkbox'),
        );
    });

    it('does not say the number again', () => {
        render(
            <NowStep stepCount={6} label="Step 4" number={4}>
                <NowStepText stepCount={6} line={LINE} />
            </NowStep>,
        );

        expect(screen.getByText('4').closest('[aria-hidden="true"]')).not.toBeNull();
    });
});
