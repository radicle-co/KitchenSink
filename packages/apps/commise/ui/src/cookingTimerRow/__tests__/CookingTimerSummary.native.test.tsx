/**
 * The native cooking timer summary: the body a timer row nests. Moved out of the old CookingTimerRow test when the row split
 * into Running, Paused and Done (decisions/0138); every row is unchanged. Mutation lens: a glyph that stays above 1.3x text
 * fails the hide rows; a time that does not use figureLarge fails the size row.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, screen } from '@testing-library/react';

import { renderWithTamagui } from '../../testing/tamaguiTesting.native.js';
import { CookingTimerSummary } from '../CookingTimerSummary.native.js';

afterEach(cleanup);

const summary = (
    <CookingTimerSummary
        figure="1:09:50"
        status="Paused"
        meta="Roast, step 4"
        accessibilityLabel="Roast, paused, 1 hour 9 minutes left"
    />
);

describe('CookingTimerSummary (native)', () => {
    it('is one accessible element named by the passed-in string', () => {
        renderWithTamagui(summary, 'light');

        expect(screen.getByLabelText('Roast, paused, 1 hour 9 minutes left')).toBeTruthy();
    });

    it('shows the time, the status and the meta', () => {
        renderWithTamagui(summary, 'light');

        expect(screen.getByText('1:09:50')).toBeTruthy();
        expect(screen.getByText('Paused')).toBeTruthy();
        expect(screen.getByText('Roast, step 4')).toBeTruthy();
    });

    it('draws the timer glyph up to 1.3x text and none above it', () => {
        renderWithTamagui(summary, 'light', 1.3);
        expect(document.querySelector('[data-commise-stub="icon"]')).not.toBeNull();
        cleanup();

        renderWithTamagui(summary, 'light', 1.31);
        expect(document.querySelector('[data-commise-stub="icon"]')).toBeNull();
    });

    it('sets the time in figureLarge, whose size grows to the display cap and no further', () => {
        renderWithTamagui(summary, 'light', 3);

        expect(getComputedStyle(screen.getByText('1:09:50')).fontSize).toBe('42px');
    });
});
