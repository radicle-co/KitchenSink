/**
 * The now step's parts on web: its words and its lines.
 *
 * Mutation lens: hyphenate before splitting at the time, drop the accent, or tick a one-line step, and a row fails.
 */
import { createFocusRequestStore, FocusRequestProvider } from '@commise/ui/focus-request';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { COOKING_STEP_FOCUS_ID } from '../../cookingFocusIds.js';
import { NowStep } from '../NowStep.js';
import { NowStepLine } from '../NowStepLine.js';
import { NowStepText } from '../NowStepText.js';
import { PAGE_CLASS, pageClass } from '../pageLayout.js';
import type { NowLine } from '../pageView.js';

afterEach(cleanup);

const LINE: NowLine = {
    text: 'Cook for 5 min.',
    ticked: false,
    current: true,
    focus: true,
    time: { start: 9, end: 14 },
};

describe('NowStepText', () => {
    it('draws the words whole, the time in the accent colour, with no tick box', () => {
        const { container } = render(<NowStepText stepCount={6} line={LINE} />);

        expect(container.textContent).toBe('Cook for 5 min.');
        expect(screen.getByText('5 min').className).toContain('text-action-text');
        expect(screen.queryByRole('checkbox')).toBeNull();
        expect(container.querySelector('.text-step-text')).not.toBeNull();
    });

    it('breaks a word wider than the row at a marked point, at its full size', () => {
        const { container } = render(
            <NowStepText stepCount={6} line={{ ...LINE, text: 'Incomprehensibilities.', time: undefined }} />,
        );

        expect(container.textContent).toContain('\u00ad');
    });
});

describe('NowStepLine', () => {
    it('is a checkbox named by its words, large while current', () => {
        const onToggle = vi.fn();
        const { container } = render(<NowStepLine stepCount={6} line={LINE} onToggle={onToggle} />);
        const box = screen.getByRole('checkbox', { name: LINE.text });

        expect(box.getAttribute('aria-checked')).toBe('false');
        expect(container.querySelector('.text-step-text')).not.toBeNull();
        fireEvent.click(box);
        expect(onToggle).toHaveBeenCalledTimes(1);
    });

    it('starts in the number’s margin, and is muted while it is not current', () => {
        const { container } = render(
            <NowStepLine stepCount={6} line={{ ...LINE, current: false, focus: false }} onToggle={vi.fn()} />,
        );

        expect(screen.getByRole('checkbox').className).toContain(PAGE_CLASS.tickRow);
        expect(container.querySelector('.text-body')?.className).toContain('text-ink-muted');
    });

    // "Worcestershire" holds the narrowest row of plain words and not the same row beside the box.
    it('breaks a word that the row beside the box cannot hold', () => {
        const { container } = render(
            <NowStepLine
                stepCount={6}
                line={{ text: 'Worcestershire.', ticked: false, current: false, focus: false, time: undefined }}
                onToggle={vi.fn()}
            />,
        );

        expect(container.textContent).toContain('\u00ad');
    });

    // "parchmenting" is 6.54 em in the body face and 6.75 em in the step face. The row beside the box holds 6.62 em of
    // the body size and 3.79 em of the step size.
    it('measures its words in the face and size it draws them in', () => {
        const line = { text: 'parchmenting', ticked: false, focus: false, time: undefined };
        const body = render(<NowStepLine stepCount={6} line={{ ...line, current: false }} onToggle={vi.fn()} />);

        expect(body.container.textContent).toBe('parchmenting');
        expect(body.container.querySelector('span.inline-block')).toBeNull();
        body.unmount();

        const current = render(<NowStepLine stepCount={6} line={{ ...line, current: true }} onToggle={vi.fn()} />);

        expect(current.container.querySelector('span.inline-block')).not.toBeNull();
    });

    it('keeps 8 px above and below its words, and a row no lower than a finger', () => {
        render(<NowStepLine stepCount={12} line={LINE} onToggle={vi.fn()} />);
        const { className } = screen.getByRole('checkbox');

        expect(className).toContain('py-[8px]');
        expect(className).toContain('min-h-[48px]');
        expect(className).toContain(pageClass(12).tickRow);
    });

    it('is small when it is not current, and muted once ticked', () => {
        const { container } = render(
            <NowStepLine
                stepCount={6}
                line={{ ...LINE, current: false, focus: false, ticked: true }}
                onToggle={vi.fn()}
            />,
        );

        expect(screen.getByRole('checkbox').getAttribute('aria-checked')).toBe('true');
        expect(container.querySelector('.text-step-text')).toBeNull();
        expect(container.querySelector('.text-body')?.className).toContain('text-ink-muted');
    });
});

describe('NowStep', () => {
    it('names its region and draws the number for the eye only, above its children', () => {
        render(
            <NowStep stepCount={6} label="Step 4 of 6" number={4}>
                <p>words</p>
            </NowStep>,
        );
        const region = screen.getByRole('region', { name: 'Step 4 of 6' });

        expect(region.textContent).toBe('4words');
        expect(screen.getByText('4').getAttribute('aria-hidden')).toBe('true');
        expect(region.className).toContain(PAGE_CLASS.now);
    });

    it('takes the wider margin of a recipe with ten steps or more', () => {
        render(
            <NowStep stepCount={12} label="Step 3 of 12" number={3}>
                words
            </NowStep>,
        );

        expect(screen.getByRole('region').className).toContain(pageClass(12).now);
        expect(screen.getByText('3').className).toContain(pageClass(12).noNumber);
    });

    it('draws no number where it is handed none, as for a step of several lines', () => {
        render(
            <NowStep stepCount={6} label="Step 4 of 6">
                words
            </NowStep>,
        );

        expect(screen.getByRole('region').textContent).toBe('words');
    });
});

describe('the step the focus moves to after a move', () => {
    const request = (part: ReactElement) => {
        const store = createFocusRequestStore();
        const { container } = render(<FocusRequestProvider store={store}>{part}</FocusRequestProvider>);

        act(() => {
            store.request(COOKING_STEP_FOCUS_ID);
        });

        return container;
    };

    it('is the words of a one-line step', () => {
        const container = request(<NowStepText stepCount={6} line={LINE} />);

        expect(document.activeElement).toBe(container.querySelector('p'));
    });

    it('is the line marked for focus in a longer step, and no other, drawn large or not', () => {
        request(
            <>
                <NowStepLine
                    stepCount={6}
                    line={{ ...LINE, current: false, focus: false, text: 'Before.' }}
                    onToggle={vi.fn()}
                />
                <NowStepLine stepCount={6} line={{ ...LINE, current: false }} onToggle={vi.fn()} />
            </>,
        );

        expect(document.activeElement).toBe(screen.getByRole('checkbox', { name: LINE.text }));
    });
});

describe('the tick box', () => {
    it('stands in a column that grows with the text, and its words know the room it takes', () => {
        const { container } = render(
            <NowStepLine stepCount={6} line={{ ...LINE, text: 'shallots', time: undefined }} onToggle={vi.fn()} />,
        );

        expect(screen.getByRole('checkbox').firstElementChild?.className).toContain('w-[1.5rem]');
        expect(container.textContent).toContain('\u00ad');
    });
});
