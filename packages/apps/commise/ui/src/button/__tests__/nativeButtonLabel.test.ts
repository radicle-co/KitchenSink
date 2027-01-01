import { describe, expect, it } from 'vitest';

import { nativeButtonLabel } from '../nativeChrome.js';

const LABELS = ['Continue cooking', 'Continue'] as const;

describe('nativeButtonLabel', () => {
    it('shows the full words at a normal text size and the short ones at 200%, on one width', () => {
        const parts = { icon: true, outlined: false };

        expect(nativeButtonLabel(LABELS, 240, 1, parts)).toBe('Continue cooking');
        expect(nativeButtonLabel(LABELS, 240, 2, parts)).toBe('Continue');
    });
});
