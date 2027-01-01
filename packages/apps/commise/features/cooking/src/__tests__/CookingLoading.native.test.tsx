/**
 * The native loading body: nothing for the first 300 ms, then three line-shaped blocks that
 * hold the step's space, hidden from assistive tech, then the "Opening the recipe…" notice as well. The timing lives in
 * the screen (`loadingPhase`); this leaf draws the phase it is handed.
 *
 * Props are the shared contract's (`cookingViewProps.ts`). Both old cases are kept, rewritten from an
 * optional `label` to the `phase`; the blank phase is new.
 */
import { render, resolvedStyle } from '@commise/ui/testing/tamagui';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

// A phone, where the step starts after the margin that holds its number.
vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        useWindowDimensions: () => ({ ...actual.useWindowDimensions(), width: 390, height: 844 }),
    };
});

import { CookingLoading } from '../CookingLoading.native.js';

afterEach(cleanup);

const LABEL = 'Opening the recipe…';

describe('CookingLoading (native)', () => {
    it('stands where the step will, so the words do not jump when the recipe arrives', () => {
        render(<CookingLoading phase="skeleton" label={LABEL} />);

        const body = screen.getByTestId('cooking-loading-skeleton').parentElement ?? document.body;

        expect([resolvedStyle(body, 'paddingInlineStart'), resolvedStyle(body, 'paddingInlineEnd')]).toEqual([
            '48px',
            '16px',
        ]);
    });

    it('draws nothing at all in the blank phase, so a quick read never flashes a skeleton', () => {
        render(<CookingLoading phase="blank" label={LABEL} />);

        expect(screen.queryByTestId('cooking-loading-skeleton')).toBeNull();
        expect(screen.queryByText(LABEL)).toBeNull();
    });

    it('holds the step’s space with three blocks hidden from assistive tech', () => {
        render(<CookingLoading phase="skeleton" label={LABEL} />);

        const skeleton = screen.getByTestId('cooking-loading-skeleton');

        expect(skeleton.getAttribute('aria-hidden')).toBe('true');
        expect(skeleton.children).toHaveLength(3);
        expect(screen.queryByText(LABEL)).toBeNull();
    });

    it('says what is loading in the label phase, keeping the blocks', () => {
        render(<CookingLoading phase="label" label={LABEL} />);

        expect(screen.getByText(LABEL)).toBeTruthy();
        expect(screen.getByTestId('cooking-loading-skeleton').children).toHaveLength(3);
    });
});
