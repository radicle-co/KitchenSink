/**
 * The now step's parts on web: its words and its lines.
 *
 * Mutation lens: hyphenate before splitting at the time, drop the accent, or tick a one-line step, and a row fails.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NowStep } from '../NowStep.js';
import { NowStepLine } from '../NowStepLine.js';
import { NowStepText } from '../NowStepText.js';
import { PAGE_CLASS } from '../pageLayout.js';
import type { NowLine } from '../pageView.js';

afterEach(cleanup);

const LINE: NowLine = { text: 'Cook for 5 min.', ticked: false, current: true, time: { start: 9, end: 14 } };

describe('NowStepText', () => {
    it('draws the words whole, the time in the accent colour, with no tick box', () => {
        const { container } = render(<NowStepText line={LINE} />);

        expect(container.textContent).toBe('Cook for 5 min.');
        expect(screen.getByText('5 min').className).toContain('text-action-text');
        expect(screen.queryByRole('checkbox')).toBeNull();
        expect(container.querySelector('.text-step-text')).not.toBeNull();
    });

    it('breaks a word wider than the row at a marked point, at its full size', () => {
        const { container } = render(
            <NowStepText line={{ ...LINE, text: 'Incomprehensibilities.', time: undefined }} />,
        );

        expect(container.textContent).toContain('\u00ad');
    });
});

describe('NowStepLine', () => {
    it('is a checkbox named by its words, large while current', () => {
        const onToggle = vi.fn();
        const { container } = render(<NowStepLine line={LINE} onToggle={onToggle} />);
        const box = screen.getByRole('checkbox', { name: LINE.text });

        expect(box.getAttribute('aria-checked')).toBe('false');
        expect(container.querySelector('.text-step-text')).not.toBeNull();
        fireEvent.click(box);
        expect(onToggle).toHaveBeenCalledTimes(1);
    });

    it('starts in the number’s margin, and is muted while it is not current', () => {
        const { container } = render(<NowStepLine line={{ ...LINE, current: false }} onToggle={vi.fn()} />);

        expect(screen.getByRole('checkbox').className).toContain(PAGE_CLASS.tickRow);
        expect(container.querySelector('.text-body')?.className).toContain('text-ink-muted');
    });

    // "Worcestershire" holds the narrowest row of plain words and not the same row beside the box.
    it('breaks a word that the row beside the box cannot hold', () => {
        const { container } = render(
            <NowStepLine
                line={{ text: 'Worcestershire.', ticked: false, current: false, time: undefined }}
                onToggle={vi.fn()}
            />,
        );

        expect(container.textContent).toContain('\u00ad');
    });

    it('is small when it is not current, and muted once ticked', () => {
        const { container } = render(
            <NowStepLine line={{ ...LINE, current: false, ticked: true }} onToggle={vi.fn()} />,
        );

        expect(screen.getByRole('checkbox').getAttribute('aria-checked')).toBe('true');
        expect(container.querySelector('.text-step-text')).toBeNull();
        expect(container.querySelector('.text-body')?.className).toContain('text-ink-muted');
    });
});

describe('NowStep', () => {
    it('names its region and draws the number for the eye only, above its children', () => {
        render(
            <NowStep label="Step 4 of 6" number={4}>
                <p>words</p>
            </NowStep>,
        );
        const region = screen.getByRole('region', { name: 'Step 4 of 6' });

        expect(region.textContent).toBe('4words');
        expect(screen.getByText('4').getAttribute('aria-hidden')).toBe('true');
        expect(region.className).toContain(PAGE_CLASS.now);
    });

    it('draws no number where it is handed none, as for a step of several lines', () => {
        render(<NowStep label="Step 4 of 6">words</NowStep>);

        expect(screen.getByRole('region').textContent).toBe('words');
    });
});
