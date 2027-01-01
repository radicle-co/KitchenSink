/**
 * The timer section's three tiers (native paint). Mutation lens: swap two fills, or press the dark "Stop" to the amber
 * wash under its white label, and a row fails.
 */
import { describe, expect, it } from 'vitest';

import { pressFillsOf } from '../../surfaceTone/surfaceTone.js';
import { themeFor } from '../../theme/themeFor.js';
import { buttonSurfacePaint } from '../surfacePaint.native.js';

describe.each(['light', 'dark'] as const)('the timer section tiers (%s)', (scheme) => {
    const theme = themeFor(scheme);

    it.each([
        ['actionSoft', 'actionSoft'],
        ['onRinging', 'onRinging'],
        ['ringingButton', 'ringingButton'],
    ] as const)('%s paints the %s role', (variant, role) => {
        expect(buttonSurfacePaint(theme, variant, 'ringing').backgroundColor).toBe(theme.colors[role]);
    });

    it.each(['actionSoft', 'ringingButton'] as const)('%s presses to the press of its surface', (variant) => {
        expect(buttonSurfacePaint(theme, variant, 'ringing', true).backgroundColor).toBe(
            pressFillsOf(theme.colors, scheme).ringing,
        );
    });

    it('keeps the dark fill of onRinging while pressed', () => {
        expect(buttonSurfacePaint(theme, 'onRinging', 'ringing', true).backgroundColor).toBe(theme.colors.onRinging);
    });
});
