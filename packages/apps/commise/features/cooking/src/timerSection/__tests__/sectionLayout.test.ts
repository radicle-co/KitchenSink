/**
 * The limit of the open section.
 *
 * Mutation lens: measure the "ago" of this minute instead of the longest one, and a row fails.
 */
import { commonMessages } from '@commise/features-core/common';
import { describe, expect, it } from 'vitest';

import { cookingMessages } from '../../messages.js';
import { makeEndedAway, makeRunning, NOW } from '../__fixtures__/makeSectionTimers.js';
import { makeViewInput } from '../__fixtures__/makeViewInput.js';
import { timerSectionMessages } from '../timerSectionMessages.js';
import { sectionLayoutOf } from '../sectionLayout.js';
import { trayRows } from '../trayRows.js';

const heightAfter = (minutes: number, width: number, height: number) => {
    const timer = makeEndedAway({ id: 'a', endedAt: NOW - minutes * 60_000 });
    const rows = trayRows({ ...makeViewInput({ state: { timers: [timer], undo: [] } }), order: undefined });

    return sectionLayoutOf(
        rows,
        { section: timerSectionMessages.en, cooking: cookingMessages.en, common: commonMessages.en },
        { width, height, scale: 2 },
    );
};

describe('sectionLayoutOf', () => {
    // Many pages, because the longer "ago" takes one more line only at some widths, and the limit shows it only at
    // some heights.
    it('does not move the page because time passes (48 and 65 minutes)', () => {
        const pages = Array.from({ length: 30 }, (_, index) => 280 + index * 8).flatMap((width) =>
            [600, 700, 800, 900].map((height) => ({ width, height })),
        );
        const after = (minutes: number) => pages.map(({ width, height }) => heightAfter(minutes, width, height));

        expect(after(48)).toEqual(after(65));
    });
});

describe('the Finish question as the foot (D183, D190)', () => {
    const question = {
        words: 'One timer is still running. Stop it, or keep it?',
        stop: 'Stop timer',
        keep: 'Keep timer',
        back: 'Back',
    };

    it('takes the step away for the Finish question on a short phone at 150% text, where the buttons leave it', () => {
        const rows = trayRows({
            ...makeViewInput({ state: { timers: [makeEndedAway({ id: 'a' })], undo: [] } }),
            order: undefined,
        });
        const copy = { section: timerSectionMessages.en, cooking: cookingMessages.en, common: commonMessages.en };
        const room = { width: 390, height: 600, scale: 1.5 };

        expect(sectionLayoutOf(rows, copy, room).step).toBe('shown');
        expect(sectionLayoutOf(rows, copy, room, question).step).toBe('hidden');
    });
});

describe('the height that shows four rows (AE11)', () => {
    const heightOf = (count: number) => {
        const timers = Array.from({ length: count }, (_, index) => makeRunning({ id: String(index), endsAt: NOW + 1 }));
        const rows = trayRows({ ...makeViewInput({ state: { timers, undo: [] } }), order: undefined });

        return sectionLayoutOf(
            rows,
            { section: timerSectionMessages.en, cooking: cookingMessages.en, common: commonMessages.en },
            { width: 390, height: 844, scale: 1 },
        ).rowsMaxHeight;
    };

    it('limits the rows of eight short timers to four and the fade, and four rows not at all', () => {
        expect(heightOf(8)).toBe(364);
        expect(heightOf(4)).toBeUndefined();
    });
});
