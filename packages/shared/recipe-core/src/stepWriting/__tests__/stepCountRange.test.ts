/** `stepCountRange`: how many written steps a source's steps may become. */
import { describe, expect, it } from 'vitest';

import { stepCountRange } from '../stepCountRange.js';

describe('stepCountRange', () => {
    it.each([
        [1, 1, 3],
        [4, 2, 9],
        [5, 3, 11],
    ])('allows %i source steps from %i to %i written ones', (sourceCount, least, most) => {
        expect(stepCountRange(sourceCount)).toEqual({ least, most });
    });
});
