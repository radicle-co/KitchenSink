import { labelWidth } from '@commise/ui/label-fit';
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

    it('takes whole sentences until, read as one paragraph, they fill two lines', () => {
        const lines = ['Preheat the oven.', 'Oil the tin.', 'Salt the bird.', 'Tie the legs.', 'Roast it.'];

        // The first two fill one line of 250 px between them, though each alone would count as a line.
        expect(words(lines, 250).lines).toEqual(['Preheat the oven.', 'Oil the tin.', 'Salt the bird.']);
    });

    it('counts the space between two sentences', () => {
        const width = labelWidth('Stir.Season.', 'interRegular', 16) + 0.01;

        expect(words(['Stir.', 'Season.', 'Bake.'], width).lines).toEqual(['Stir.', 'Season.']);
    });

    it('stops at one long line, which already fills two', () => {
        const long = 'Lay the chicken in a large tin and tuck the lemon halves and the rosemary under it.';

        expect(words([long, 'Roast for 35 to 40 min.'], 250).lines).toEqual([long]);
    });

    it('shows the range note when the words do not reach the timed line', () => {
        expect(words(['Stir the sauce.', 'Season it well.', 'Roast for 35 to 40 min.'], 120).range).toBe(note);
    });

    it('shows no note when the words hold the timed line', () => {
        expect(words(['Roast for 35 to 40 min.', 'Baste it.']).range).toBeUndefined();
    });

    it('has no words when the step cannot be read', () => {
        expect(words([])).toEqual({ lines: [], range: undefined });
    });
});

describe('what a done row quotes only for a timer the step offered', () => {
    const cue = 'Roast for 35 to 40 min, until the juices run clear.';
    const step = { number: 2, lines: ['Heat the oven.', 'Season it.', cue], timerSeconds: 2100 };
    const row = (origin: 'offer' | 'added', language: 'en' | undefined) =>
        doneRow({
            timer: makeEndedAway({
                origin: origin === 'offer' ? { kind: 'offer', lineIndex: null } : { kind: 'added' },
            }),
            step,
            space: { width: 150, scale: 1 },
            copy,
            language,
        });

    it('shows the first lines, not the doneness sentence, for a timer the cook added, and no range', () => {
        expect(row('added', 'en')).toEqual({ lines: ['Heat the oven.', 'Season it.'], range: undefined });
    });

    it('shows the first lines and the range note when no language can be told', () => {
        expect(row('offer', undefined)).toEqual({ lines: ['Heat the oven.', 'Season it.'], range: note });
    });
});

describe('the words of a done row at large text', () => {
    it('measures the words at the size they are drawn at', () => {
        const lines = ['Stir the sauce gently now.', 'Season it.'];
        const row = (scale: number) =>
            doneRow({
                timer: makeEndedAway({ origin: { kind: 'added' } }),
                step: { number: 2, lines, timerSeconds: 2100 },
                space: { width: 320, scale },
                copy,
                language: 'en',
            });

        expect(row(1).lines).toEqual(lines);
        expect(row(2).lines).toEqual(['Stir the sauce gently now.']);
    });
});
