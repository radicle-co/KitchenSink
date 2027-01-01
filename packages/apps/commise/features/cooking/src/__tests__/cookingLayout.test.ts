import { describe, expect, it } from 'vitest';

import { NOTICE_COLUMN } from '../cookingLayout.js';

describe('the cooking surface widths', () => {
    it('writes the notice column at 480, its class holding the number', () => {
        expect(NOTICE_COLUMN).toEqual({ maxPx: 480, webClassName: 'max-w-[480px]' });
        expect(NOTICE_COLUMN.webClassName).toContain(String(NOTICE_COLUMN.maxPx));
    });
});
