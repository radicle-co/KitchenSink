import { labelWidth } from '@commise/ui/label-fit';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { ResumeEnd } from '../ResumeCardParts.js';

/** Beside the label: the footer's margins, the button's padding (the wider window's) and its outline. */
const BESIDE_LABEL = 20 + 40 + 2;

/** The English full words, up to a two-digit count of timers. */
const FULL = ['End this session', 'End this session and its timer', 'End this session and its 12 timers'];

const mount = (full: string, spoken: string): void => {
    render(<ResumeEnd full={full} short="Short" shortSpoken={spoken} focusRequested={false} onPress={() => {}} />);
};

describe('the words of "End this session" on an unavailable web card (D5, D213)', () => {
    afterEach(cleanup);

    it.each(FULL)('"%s" fits from the card width at which it shows', (full) => {
        mount(full, 'Spoken');
        const [, rem] = /@\[([\d.]+)rem\]:inline(?:\s|$)/.exec(screen.getByText(full).className) ?? [];

        expect(labelWidth(full, 'interSemibold', 16)).toBeLessThanOrEqual(Number(rem) * 16 - BESIDE_LABEL);
    });

    it('holds the spoken short words beside the short words it hides from a screen reader', () => {
        mount('Full', 'Spoken');

        expect(screen.getByText('Short').getAttribute('aria-hidden')).toBe('true');
        expect(screen.getByText('Spoken').className).toContain('sr-only');
        expect(screen.getByRole('button').getAttribute('aria-label')).toBeNull();
    });
});
