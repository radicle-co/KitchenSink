// @vitest-environment jsdom
/**
 * The web Data sources loading state (design §S16): a polite status whose content is the caption, beside three
 * placeholder cards a screen reader never reaches.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

import { containerLimitsOf } from '../__fixtures__/containerLimitsOf.js';
import { DataSourcesSkeleton } from '../DataSourcesSkeleton.js';

afterEach(cleanup);

describe('DataSourcesSkeleton (web)', () => {
    it('announces the caption politely, as real text', () => {
        render(<DataSourcesSkeleton />);

        const status = screen.getByRole('status');

        expect(status.textContent).toBe('Loading data sources…');
        expect(status.getAttribute('aria-live')).not.toBe('assertive');
    });

    it('draws three placeholder cards, all hidden from assistive technology', () => {
        const { container } = render(<DataSourcesSkeleton />);

        const hidden = container.querySelector('[aria-hidden="true"]');

        expect(hidden?.children).toHaveLength(3);
        // Nothing hidden is also the status: the caption stays readable.
        expect(hidden?.contains(screen.getByRole('status'))).toBe(false);
    });

    // The heights are the new card's at a narrow and at a wide window; the browser spec measures them against it.
    it('draws each placeholder about as tall as a card, narrow and wide, in a container of its own', () => {
        const { container } = render(<DataSourcesSkeleton />);
        const hidden = container.querySelector('[aria-hidden="true"]');

        expect(hidden?.className).toContain('@container');
        // The one limit a placeholder changes at is the card's roomy one.
        expect(containerLimitsOf(container)).toEqual([36]);

        for (const card of hidden?.children ?? []) {
            expect(card.className.split(' ')).toEqual(
                expect.arrayContaining(['h-[25.125rem]', '@min-[36rem]:h-[20.375rem]', 'rounded-xl']),
            );
        }
    });
});
