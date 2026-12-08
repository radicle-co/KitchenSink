import { describe, expect, it } from 'vitest';

import { timerCancelFocusId, timerPrimaryFocusId } from '../cookingFocusIds.js';

/**
 * Each timer's controls answer to ids of their own, so the focus store can tell which control holds focus when a
 * timer ends. Mutation lens: a Cancel id that does not carry the timer id gives every Cancel one id.
 */
describe('the timer row focus ids', () => {
    it('gives each timer its own Cancel id, apart from its primary id and from another timer’s', () => {
        expect(timerCancelFocusId('a')).not.toBe(timerCancelFocusId('b'));
        expect(timerCancelFocusId('a')).not.toBe(timerPrimaryFocusId('a'));
        expect(timerCancelFocusId('t_7')).toContain('t_7');
    });

    it('gives each timer its own primary id', () => {
        expect(timerPrimaryFocusId('a')).not.toBe(timerPrimaryFocusId('b'));
    });
});
