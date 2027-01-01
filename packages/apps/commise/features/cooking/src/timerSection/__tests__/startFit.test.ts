/** Mutation lens: keep the clock when it does not fit, take the short words before the clock leaves, and a row fails. */
import { snugButtonWidth } from '@commise/ui/button';
import { describe, expect, it } from 'vitest';

import { startFit } from '../startFit.js';

const STARTED = {
    kind: 'started',
    lineIndex: 0,
    words: ['5 min timer started', 'Timer started'],
    spoken: '5 minute timer started',
} as const;

const START = { kind: 'start', lineIndex: 0, seconds: 300, labels: ['Start 5 min'], refusal: undefined } as const;

const at = (width: number, scale: number) => ({ room: { width, height: 844, scale }, stepCount: 3 });

describe('startFit (spec 6 and 18.3)', () => {
    it.each([
        ['the full words with the clock', 390, 1, '5 min timer started', 'timer'],
        ['the full words, the clock gone', 320, 1.6, '5 min timer started', undefined],
        ['the short words, without the clock', 320, 2, 'Timer started', undefined],
    ] as const)('gives the started line %s', (_, width, scale, words, glyph) => {
        expect(startFit(STARTED, at(width, scale))).toEqual({ words, glyph });
    });

    it('keeps Start’s one label, and lets only its clock go', () => {
        expect(startFit(START, at(390, 1))).toEqual({ words: 'Start 5 min', glyph: 'timer' });
        expect(startFit(START, at(200, 2))).toEqual({ words: 'Start 5 min', glyph: undefined });
    });

    // The column of the narrowest page is the page less 32.
    it('keeps the clock only where the button that draws it fits the column', () => {
        const needed = Math.ceil(snugButtonWidth(1, 'Start 5 min', true));

        expect(startFit(START, at(needed + 32, 1)).glyph).toBe('timer');
        expect(startFit(START, at(needed + 31, 1)).glyph).toBeUndefined();
    });
});
