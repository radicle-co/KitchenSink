/**
 * The cook's words under a done timer (R25). Mutation lens: a dropped line, words that are no link, a link that does
 * nothing, a range note inside the link, and an empty link each fail a row here.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DoneStepWords } from '../DoneStepWords.js';

const LINES = ['Roast for 35 to 40 min.', 'Check the juices run clear.'];
const RANGE = 'The recipe says 35 to 40 min. Check it now.';

afterEach(cleanup);

const drawn = (element: HTMLElement): string => (element.textContent ?? '').replaceAll('\u00ad', '');

describe('DoneStepWords', () => {
    it('draws the lines as one paragraph with the step after them, all one link', () => {
        const onOpen = vi.fn();

        render(<DoneStepWords width={268} lines={LINES} range={undefined} label="Step 3" onOpen={onOpen} />);
        fireEvent.click(screen.getByRole('link'));

        expect(drawn(screen.getByRole('link'))).toBe('Roast for 35 to 40 min. Check the juices run clear. Step 3');
        expect(onOpen).toHaveBeenCalledTimes(1);
    });

    it('keeps the words as the link when the step has no label of its own', () => {
        render(<DoneStepWords width={268} lines={LINES} range={undefined} label={undefined} onOpen={vi.fn()} />);

        expect(drawn(screen.getByRole('link'))).toBe('Roast for 35 to 40 min. Check the juices run clear.');
    });

    it('keeps the step as the link when there are no words', () => {
        render(<DoneStepWords width={268} lines={[]} range={undefined} label="Step 3" onOpen={vi.fn()} />);

        expect(drawn(screen.getByRole('link'))).toBe('Step 3');
    });

    it('draws no link when there is neither', () => {
        render(<DoneStepWords width={268} lines={[]} range={undefined} label={undefined} onOpen={vi.fn()} />);

        expect(screen.queryByRole('link')).toBeNull();
    });

    it('draws the range note under the words and outside the link', () => {
        render(<DoneStepWords width={268} lines={LINES} range={RANGE} label="Step 3" onOpen={vi.fn()} />);

        expect(screen.getByText(RANGE)).toBeTruthy();
        expect(drawn(screen.getByRole('link'))).not.toContain('Check it now');
    });

    it('breaks a word wider than its column at marked points, and keeps it whole in a wide one', () => {
        const word = ['Donaudampfschifffahrtsgesellschaft'];
        const view = render(
            <DoneStepWords width={80} lines={word} range={undefined} label={undefined} onOpen={vi.fn()} />,
        );

        expect(screen.getByRole('link').textContent).toContain('\u00ad');

        view.rerender(<DoneStepWords width={4000} lines={word} range={undefined} label={undefined} onOpen={vi.fn()} />);

        expect(screen.getByRole('link').textContent).not.toContain('\u00ad');
    });
});
