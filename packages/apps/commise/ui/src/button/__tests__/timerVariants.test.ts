/**
 * The timer section's three tiers (web), each named by the colour role it paints: Start, "Stop" and "+ 5 min".
 * Mutation lens: give a tier another fill or label role, or drop the neutral press of a light fill, and a row fails.
 */
import { describe, expect, it } from 'vitest';

import { buttonSurfaceClass } from '../surfaceClass.js';

const tokensOf = (classes: string): string[] => classes.split(/\s+/u);

describe('buttonSurfaceClass — the timer section tiers', () => {
    it.each([
        ['actionSoft', 'bg-action-soft', 'text-on-action-soft'],
        ['onRinging', 'bg-on-ringing', 'text-on-ringing-fill'],
        ['ringingButton', 'bg-ringing-button', 'text-on-ringing'],
    ] as const)('%s paints %s under %s', (variant, fill, label) => {
        const tokens = tokensOf(buttonSurfaceClass(variant));

        expect(tokens).toContain(fill);
        expect(tokens).toContain(label);
    });

    it.each(['actionSoft', 'ringingButton'] as const)('%s presses to the press of its surface', (variant) => {
        expect(buttonSurfaceClass(variant)).toContain('active:bg-(--cm-press');
    });

    it('keeps the dark fill of onRinging under its white label while pressed', () => {
        expect(buttonSurfaceClass('onRinging')).not.toContain('--cm-press');
    });
});
