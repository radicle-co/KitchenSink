/**
 * The cook's words under a done timer on native (R25). Mutation lens: words that are no link, break points that are
 * heard, a link that does nothing, a range note inside the link, and an empty link each fail a row here.
 */
import { render } from '@commise/ui/testing/tamagui';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DoneStepWords } from '../DoneStepWords.native.js';

const LINES = ['Roast for 35 to 40 min.', 'Check the juices run clear.'];
const WORDS = 'Roast for 35 to 40 min. Check the juices run clear.';
const RANGE = 'The recipe says 35 to 40 min. Check it now.';

afterEach(cleanup);

describe('DoneStepWords (native)', () => {
    it('draws the words and the step as one link', () => {
        const onOpen = vi.fn();

        render(<DoneStepWords width={300} lines={LINES} range={undefined} label="Step 3" onOpen={onOpen} />);
        fireEvent.click(screen.getByRole('link'));

        expect(screen.getByRole('link').textContent).toBe(`${WORDS} Step 3`);
        expect(screen.getByLabelText(`${WORDS} Step 3`)).toBeTruthy();
        expect(onOpen).toHaveBeenCalledTimes(1);
    });

    it('names the link by the cook’s words, not by the drawn break points', () => {
        const word = ['Donaudampfschifffahrtsgesellschaft'];

        render(<DoneStepWords width={80} lines={word} range={undefined} label={undefined} onOpen={vi.fn()} />);

        expect(screen.getByLabelText('Donaudampfschifffahrtsgesellschaft')).toBeTruthy();
        expect(screen.getByRole('link').textContent).not.toBe('Donaudampfschifffahrtsgesellschaft');
    });

    it('keeps the step as the link when there are no words', () => {
        render(<DoneStepWords width={300} lines={[]} range={undefined} label="Step 3" onOpen={vi.fn()} />);

        expect(screen.getByRole('link').textContent).toBe('Step 3');
    });

    it('draws no link when there is neither', () => {
        render(<DoneStepWords width={300} lines={[]} range={undefined} label={undefined} onOpen={vi.fn()} />);

        expect(screen.queryByRole('link')).toBeNull();
    });

    it('draws the range note under the words and outside the link', () => {
        render(<DoneStepWords width={300} lines={LINES} range={RANGE} label="Step 3" onOpen={vi.fn()} />);

        expect(screen.getByText(RANGE)).toBeTruthy();
        expect(screen.getByRole('link').textContent).not.toContain('Check it now');
    });
});
