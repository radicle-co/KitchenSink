/**
 * The one reduced-motion rule for a programmatic scroll. Mutation lens: swap the two answers, or drop the `matchMedia`
 * guard, and a test below fails.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { scrollBehaviorOf } from '../scrollBehaviorOf.js';

afterEach(() => {
    vi.unstubAllGlobals();
});

const prefersReducedMotion = (reduce: boolean): void => {
    vi.stubGlobal('matchMedia', (query: string) => ({
        matches: reduce && query === '(prefers-reduced-motion: reduce)',
    }));
};

describe('scrollBehaviorOf', () => {
    it('is smooth without a preference, and instant under reduced motion', () => {
        prefersReducedMotion(false);
        expect(scrollBehaviorOf()).toBe('smooth');

        prefersReducedMotion(true);
        expect(scrollBehaviorOf()).toBe('auto');
    });

    it('is smooth in a browser without matchMedia', () => {
        vi.stubGlobal('matchMedia', undefined);

        expect(scrollBehaviorOf()).toBe('smooth');
    });
});
