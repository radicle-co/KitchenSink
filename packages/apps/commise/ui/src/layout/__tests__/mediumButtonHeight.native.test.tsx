/**
 * The height a medium native Button really has at a text scale: the touch floor, or its two paddings plus one label
 * line at the capped scale when that is taller. A scroll region that must hold one such button reads it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const platform = vi.hoisted((): { os: 'ios' | 'android' } => ({ os: 'ios' }));

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        Platform: {
            ...actual.Platform,
            get OS() {
                return platform.os;
            },
        },
    };
});

import { mediumButtonHeight } from '../mediumButtonHeight.native.js';

afterEach(() => {
    platform.os = 'ios';
});

describe('mediumButtonHeight', () => {
    it('is the touch floor while the label line is short: 44 on iOS, 48 on Android, at the default scale', () => {
        expect(mediumButtonHeight(1)).toBe(44);
        platform.os = 'android';
        expect(mediumButtonHeight(1)).toBe(48);
    });

    it('grows with the label line: two 8 pt paddings plus a 20 pt line at 2x is 56', () => {
        expect(mediumButtonHeight(2)).toBe(56);
    });

    it('stops growing at the 2x cap, because the label stops', () => {
        expect(mediumButtonHeight(3)).toBe(56);
    });

    it('never falls below the floor for a scale under 1', () => {
        expect(mediumButtonHeight(0.8)).toBe(44);
    });
});
