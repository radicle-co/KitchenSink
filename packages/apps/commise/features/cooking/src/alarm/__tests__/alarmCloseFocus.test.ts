/**
 * The one rule for where focus goes once the alarm has closed. Mutation lens: a rule that ignores the sheet, one that
 * swaps the two timer outcomes, and one that lets the sheet lose to a present timer each fail a row here.
 */
import { describe, expect, it } from 'vitest';

import { alarmCloseFocusTarget } from '../alarmCloseFocus.js';

describe('alarmCloseFocusTarget', () => {
    it.each([
        { timerPresent: true, sheetOpen: true, target: 'sheetTitle' },
        { timerPresent: false, sheetOpen: true, target: 'sheetTitle' },
        { timerPresent: true, sheetOpen: false, target: 'timerPause' },
        { timerPresent: false, sheetOpen: false, target: 'afterGone' },
    ] as const)('timer present $timerPresent, sheet open $sheetOpen: $target', ({ target, ...input }) => {
        expect(alarmCloseFocusTarget(input)).toBe(target);
    });
});
