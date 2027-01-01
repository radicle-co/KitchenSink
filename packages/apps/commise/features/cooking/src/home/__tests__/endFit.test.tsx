import { labelWidth } from '@commise/ui/label-fit';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { ResumeEnd } from '../ResumeEnd.js';

/** Beside the label: the footer's margins, the button's padding (the wider window's) and its outline. */
const BESIDE_LABEL = 20 + 40 + 2;

/** The English full words, up to a two-digit count of timers. */
const FULL = ['End this session', 'End this session and its timer', 'End this session and its 12 timers'];

const mount = (full: string, spoken: string): void => {
    render(
        <ResumeEnd
            full={full}
            short="Short"
            lastShort="Last"
            shortSpoken={spoken}
            focusRequested={false}
            onPress={() => {}}
        />,
    );
};

const ENGLISH_SHORT = 'End session';

describe('the words of "End this session" on an unavailable web card (D5, D213)', () => {
    afterEach(cleanup);

    it.each(FULL)('"%s" fits from the card width at which it shows', (full) => {
        mount(full, 'Spoken');
        const [, rem] = /@\[([\d.]+)rem\]:inline(?:\s|$)/.exec(screen.getByText(full).className) ?? [];

        expect(labelWidth(full, 'interSemibold', 16)).toBeLessThanOrEqual(Number(rem) * 16 - BESIDE_LABEL);
    });

    // D214: never two lines. A card in the strip is 264 wide and its lone form 288; 12 of it is the card's own padding.
    // From a 768 window the button's padding is 20, not 12: a card of a column there is 284 to 298.
    it.each(
        [
            ...[264, 288].map((card) => ({ card, padding: 12 })),
            ...[284, 298].map((card) => ({ card, padding: 20 })),
        ].flatMap((size) => [1, 1.5, 1.9, 2].map((scale) => ({ ...size, scale }))),
    )(
        '"End session" fits wherever it shows (text $scale, card $card, padding $padding)',
        ({ scale, card, padding }) => {
            mount('Full', 'Spoken');
            const [, from] = /@\[([\d.]+)rem\]:inline(?:\s|$)/.exec(screen.getByText('Short').className) ?? [];
            const shows = (card - 12) / (16 * scale) >= Number(from);
            // Padding grows with the text; the footer's margins and the outline do not.
            const room = card - 12 - 20 - 2 - 2 * padding * scale;

            expect(Number(from)).toBeGreaterThan(0);
            // At the base text size both cards say "End session", and one limit swaps it with "End": never both.
            expect(shows || scale > 1).toBe(true);
            expect(screen.getByText('Last').className).toContain(`@[${String(from)}rem]:hidden`);
            expect(shows && labelWidth(ENGLISH_SHORT, 'interSemibold', 16 * scale) > room).toBe(false);
        },
    );

    it('holds the spoken short words beside each short form it hides from a screen reader', () => {
        mount('Full', 'Spoken');

        expect(screen.getByText('Short').getAttribute('aria-hidden')).toBe('true');
        expect(screen.getByText('Last').getAttribute('aria-hidden')).toBe('true');
        expect(screen.getByText('Spoken').className).toContain('sr-only');
        expect(screen.getByRole('button').getAttribute('aria-label')).toBeNull();
    });
});
