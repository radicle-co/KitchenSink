/**
 * The limit of the open section.
 *
 * Mutation lens: measure the "ago" of this minute instead of the longest one, and a row fails.
 */
import { commonMessages } from '@commise/features-core/common';
import { describe, expect, it } from 'vitest';

import { cookingMessages } from '../../messages.js';
import { makeEndedAway, NOW } from '../__fixtures__/makeSectionTimers.js';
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
        { room: { width, height, scale: 2 }, width: width - 32 },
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
