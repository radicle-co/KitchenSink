import { describe, expect, it } from 'vitest';

import { createButtonAway } from '../createButtonAway.js';

const ALL = { dishOpen: true, lowWindow: true, atTop: true, pageScrolls: true };

describe('createButtonAway (D4)', () => {
    it('is away at rest on a low window that scrolls, while a dish is open', () => {
        expect(createButtonAway(ALL)).toBe(true);
    });

    it.each(Object.keys(ALL))('shows when only "%s" does not hold', (key) => {
        expect(createButtonAway({ ...ALL, [key]: false })).toBe(false);
    });
});
