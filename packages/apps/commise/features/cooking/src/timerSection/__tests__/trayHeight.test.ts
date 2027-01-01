/**
 * The limit of the open section.
 *
 * Mutation lens: measure the "ago" of this minute instead of the longest one, and a row fails.
 */
import { describe, expect, it } from 'vitest';

import { cookingMessages } from '../../messages.js';
import { makeEndedAway, NOW } from '../__fixtures__/makeSectionTimers.js';
import { makeViewInput } from '../__fixtures__/makeViewInput.js';
import { timerSectionMessages } from '../timerSectionMessages.js';
import { trayHeightOf } from '../trayHeight.js';
import { trayRows } from '../trayRows.js';

const heightAfter = (minutes: number) => {
    const timer = makeEndedAway({ id: 'a', endedAt: NOW - minutes * 60_000 });
    const rows = trayRows({ ...makeViewInput({ state: { timers: [timer], undo: [] } }), order: undefined });

    return trayHeightOf(
        rows,
        { section: timerSectionMessages.en, cooking: cookingMessages.en },
        { room: { width: 320, height: 640, scale: 2 }, width: 288 },
    );
};

describe('trayHeightOf', () => {
    it('does not move the page because time passes (48 and 65 minutes)', () => {
        expect(heightAfter(48)).toEqual(heightAfter(65));
    });
});
