/**
 * The web cooking timer summary: the body a timer row nests. Moved out of the old CookingTimerRow test when the row split
 * into Running, Paused and Done (decisions/0138); every row is unchanged. Mutation lens: a time that may wrap fails the fit
 * row; a visible text read aloud fails the hidden row; a glyph that does not shrink above 1.3x text fails the glyph row.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

import { leadingGlyphWebStyle } from '../../text/scaledType.js';
import { CookingTimerSummary } from '../CookingTimerSummary.js';

afterEach(cleanup);

const summary = (
    <CookingTimerSummary figure="1:09:50" meta="Roast, step 4" accessibilityLabel="Roast, 1 hour 9 minutes left" />
);

describe('CookingTimerSummary (web)', () => {
    it('names itself with the passed-in string, and hides its visible text from assistive tech', () => {
        render(summary);

        expect(screen.getByText('Roast, 1 hour 9 minutes left').className).toContain('sr-only');
        expect(screen.getByText('1:09:50').closest('[aria-hidden="true"]')).not.toBeNull();
        expect(screen.getByText('Roast, step 4').closest('[aria-hidden="true"]')).not.toBeNull();
    });

    it('never lets the time wrap or shrink, and lets the meta wrap', () => {
        render(summary);

        expect(screen.getByText('1:09:50').className).toContain('whitespace-nowrap');
        expect(screen.getByText('1:09:50').className).toContain('shrink-0');
        expect(screen.getByText('Roast, step 4').className).toContain('min-w-0');
        expect(screen.getByText('Roast, step 4').className).not.toContain('whitespace-nowrap');
    });

    it('sets the time in the figureLarge role', () => {
        render(summary);

        expect(screen.getByText('1:09:50').className).toContain('text-figure-large');
        expect(screen.getByText('1:09:50').className).toContain('tabular-nums');
    });

    it('shows its status word when given one, and none otherwise', () => {
        const { rerender } = render(summary);

        expect(screen.queryByText('Paused')).toBeNull();

        rerender(
            <CookingTimerSummary
                figure="4:30"
                status="Paused"
                meta="Roast"
                accessibilityLabel="Roast, paused, 4 minutes 30 seconds left"
            />,
        );

        expect(screen.getByText('Paused')).toBeTruthy();
    });

    it('draws a timer glyph in a box that the web hide rule shrinks to nothing above 1.3x text', () => {
        const { container } = render(summary);
        const box = container.querySelector('svg.lucide-timer')?.parentElement;

        expect(box).toBeInstanceOf(HTMLElement);

        const reference = document.createElement('span');
        reference.style.width = leadingGlyphWebStyle().width;

        expect(box?.style.width).not.toBe('');
        expect(box?.style.width).toBe(reference.style.width);
        expect(box?.style.overflow).toBe('hidden');
    });
});
