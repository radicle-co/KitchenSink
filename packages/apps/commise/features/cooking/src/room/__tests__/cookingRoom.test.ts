import { describe, expect, it } from 'vitest';

import { hasAsideColumn, isSideways } from '../cookingRoom.js';

describe('the ingredients column of the cooking page', () => {
    it.each([
        [1024, 1, true],
        [1023, 1, false],
        [1240, 1.25, true],
        [1239, 1.25, false],
    ])('at %i px, scale %s, is there: %s', (width, scale, aside) => {
        expect(hasAsideColumn({ width, height: 800, scale })).toBe(aside);
    });
});

describe('a phone held sideways', () => {
    it.each([
        [640, 416, true],
        [639, 416, false],
        [640, 417, false],
        [1024, 416, false],
    ])('%ix%i is sideways: %s', (width, height, sideways) => {
        expect(isSideways({ width, height, scale: 1 })).toBe(sideways);
    });
});
