import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { TimerLine } from '../TimerLine.js';

const fillOf = (container: HTMLElement) => container.querySelector<HTMLElement>('span > span');

describe('TimerLine (web)', () => {
    it.each([
        ['progressFill', 'var(--color-progress-fill)'],
        ['lineControl', 'var(--color-line-control)'],
        ['ringing', 'var(--color-ringing)'],
    ] as const)('fills the share that is left in %s', (fill, colour) => {
        const { container } = render(<TimerLine fraction={0.25} fill={fill} />);

        expect(fillOf(container)?.style.width).toBe('25%');
        expect(fillOf(container)?.style.backgroundColor).toBe(colour);
    });

    it('is hidden from a screen reader', () => {
        const { container } = render(<TimerLine fraction={1} fill="ringing" />);

        expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
    });
});
