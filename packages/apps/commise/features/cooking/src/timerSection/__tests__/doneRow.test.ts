import { describe, expect, it } from 'vitest';

import { cookingMessages } from '../../messages.js';
import { makeEndedAway } from '../__fixtures__/makeSectionTimers.js';
import { doneRow } from '../doneRow.js';

const copy = cookingMessages.en;
const timer = makeEndedAway({ origin: { kind: 'offer', lineIndex: null } });
const note = 'The recipe says 35 min to 40 min. Check it now.';
const words = (lines: readonly string[], width = 300, language: 'en' | undefined = 'en') =>
    doneRow({ timer, step: { number: 2, lines, timerSeconds: 2100 }, space: { width, scale: 1 }, copy, language });

describe('the words of a done row (R25, R30)', () => {
    it('quotes the doneness sentence and shows no range note, since the quote holds it (AE36)', () => {
        const cue = 'Roast for 35 to 40 min, until the juices run clear.';

        expect(words(['Heat the oven.', cue])).toEqual({ lines: [cue], range: undefined });
    });

    it('takes whole lines from the start until they fill two lines', () => {
        const lines = ['Stir.', 'Season it.', 'Roast for 35 to 40 min.'];

        expect(words(lines).lines).toEqual(['Stir.', 'Season it.']);
    });

    it('stops at one long line, which already fills two', () => {
        const long = 'Lay the chicken in a large tin and tuck the lemon halves and the rosemary under it.';

        expect(words([long, 'Roast for 35 to 40 min.'], 250).lines).toEqual([long]);
    });

    it('shows the range note when the words do not reach the timed line', () => {
        expect(words(['Stir.', 'Season it.', 'Roast for 35 to 40 min.']).range).toBe(note);
    });

    it('shows no note when the words hold the timed line', () => {
        expect(words(['Roast for 35 to 40 min.', 'Baste it.']).range).toBeUndefined();
    });

    it('has no words when the step cannot be read', () => {
        expect(words([])).toEqual({ lines: [], range: undefined });
    });
});
