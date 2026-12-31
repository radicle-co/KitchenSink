/**
 * The now step's parts on native: the step's words, its ticked lines and its number.
 *
 * Mutation lens: draw the whole line in the accent, give a one-line step a tick, lose the checked state, shrink a line
 * that is not current to nothing, or draw the number where the room has none, and a row fails.
 */
import { nativeTokens } from '@commise/ui/native';
import { render, resolvedStyle } from '@commise/ui/testing/tamagui';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const viewport = vi.hoisted(() => ({ width: 390 }));

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        useWindowDimensions: () => ({ ...actual.useWindowDimensions(), width: viewport.width, height: 844 }),
    };
});

import { NowStep } from '../NowStep.native.js';
import { NowStepLine } from '../NowStepLine.native.js';
import { NowStepText } from '../NowStepText.native.js';
import type { NowLine } from '../pageView.js';

afterEach(() => {
    cleanup();
    viewport.width = 390;
});

const LINE: NowLine = { text: 'Cook for 5 min.', ticked: false, current: true, time: { start: 9, end: 14 } };

const sizeOf = (text: string): string => resolvedStyle(screen.getByText(text), 'fontSize');

describe('NowStepText', () => {
    it('draws the words whole in the step face, only the time in the accent', () => {
        const { container } = render(<NowStepText line={LINE} />);

        expect(container.textContent).toBe('Cook for 5 min.');
        expect(resolvedStyle(screen.getByText('5 min'), 'color')).not.toBe(
            resolvedStyle(screen.getByText('5 min').parentElement!, 'color'),
        );
        expect(sizeOf('5 min')).toBe(`${String(nativeTokens.type.stepText.fontSize)}px`);
        expect(screen.queryByRole('checkbox')).toBeNull();
    });
});

describe('NowStepLine', () => {
    it('is a checkbox named by its words that reports its state and its press', () => {
        const onToggle = vi.fn();
        render(<NowStepLine line={LINE} onToggle={onToggle} />);
        const box = screen.getByRole('checkbox', { name: LINE.text });

        expect(box.getAttribute('aria-checked')).toBe('false');
        fireEvent.click(box);
        expect(onToggle).toHaveBeenCalledTimes(1);
    });

    it('is muted while it is not current', () => {
        render(<NowStepLine line={{ ...LINE, current: false }} onToggle={vi.fn()} />);
        render(
            <NowStepLine line={{ text: 'Now.', ticked: false, current: true, time: undefined }} onToggle={vi.fn()} />,
        );

        expect(resolvedStyle(screen.getByText('5 min').parentElement!, 'color')).not.toBe(
            resolvedStyle(screen.getByText('Now.'), 'color'),
        );
    });

    it('is body sized when it is not current, and keeps its words in a narrow room', () => {
        viewport.width = 160;
        render(
            <NowStepLine
                line={{ text: 'Salt it.', ticked: true, current: false, time: undefined }}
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
            <NowStep label="Step 4 of 6" number={4}>
                words
            </NowStep>,
        );

        expect(screen.getByRole('region', { name: 'Step 4 of 6' }).textContent).toBe('4words');
    });

    it('draws no number where it is handed none, as for a step of several lines', () => {
        render(<NowStep label="Step 4 of 6">words</NowStep>);

        expect(screen.getByRole('region').textContent).toBe('words');
    });

    it('pads as the picture does from the edge of the page', () => {
        render(
            <NowStep label="Step 4 of 6" number={4}>
                words
            </NowStep>,
        );

        expect(resolvedStyle(screen.getByRole('region'), 'paddingInlineStart')).toBe('48px');
    });

    it('draws no number where the room has none', () => {
        viewport.width = 220;
        render(
            <NowStep label="Step 4 of 6" number={4}>
                words
            </NowStep>,
        );

        expect(screen.getByRole('region').textContent).toBe('words');
    });
});
