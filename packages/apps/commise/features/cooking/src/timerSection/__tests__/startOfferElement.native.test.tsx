/** Mutation lens: draw the wrong part for an offer, lose the hint or a press, or ignore the fit, and a row fails. */
import { render } from '@commise/ui/testing/tamagui';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { startOfferElement } from '../startOfferElement.js';
import type { StartOffer } from '../startOffer.js';

afterEach(cleanup);

const space = { room: { width: 390, height: 844, scale: 1 }, stepCount: 3 };
const narrow = { room: { width: 320, height: 568, scale: 2 }, stepCount: 3 };

const draw = (offer: StartOffer, { hint = undefined as string | undefined, at = space } = {}) => {
    const start = vi.fn();
    const element = startOfferElement({ offer, hint, start }, at);
    const drawn = render(<>{element}</>);

    return { element, start, drawn };
};

const STARTED = {
    kind: 'started',
    lineIndex: 0,
    words: ['5 min timer started', 'Timer started'],
    spoken: '5 minute timer started',
} as const;

describe('startOfferElement', () => {
    it('draws nothing for a step with no time', () => {
        expect(draw({ kind: 'none' }).element).toBeNull();
    });

    it('draws Start, which starts', () => {
        const { start } = draw({
            kind: 'start',
            lineIndex: 0,
            seconds: 300,
            labels: ['Start 5 min'],
            refusal: undefined,
        });

        fireEvent.click(screen.getByRole('button', { name: 'Start 5 min' }));
        expect(start).toHaveBeenCalledTimes(1);
    });

    it('draws the started line, and the hint under it', () => {
        const { drawn } = draw(STARTED, { hint: 'Tap it below to pause or cancel.' });
        const text = drawn.container.textContent ?? '';

        expect(screen.queryByRole('button')).toBeNull();
        expect(text.indexOf('5 min timer started')).toBeLessThan(text.indexOf('Tap it below'));
    });

    it('draws the short words where the full ones do not fit', () => {
        draw(STARTED, { at: narrow });

        expect(screen.getByText('Timer started')).toBeTruthy();
        expect(screen.queryByText('5 min timer started')).toBeNull();
    });

    it('draws the done line with no hint', () => {
        draw({ kind: 'done', lineIndex: 0, words: ['5 min timer done', 'Timer done'], spoken: '5 min timer done' });

        expect(screen.getByText('5 min timer done')).toBeTruthy();
    });
});
