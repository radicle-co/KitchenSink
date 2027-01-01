/** Mutation lens: give every row one pad, or lose a case of the cancelled or narrowest rules, and a row fails. */
import { describe, expect, it } from 'vitest';

import { trayRowPadOf } from '../trayRowPad.js';

describe('trayRowPadOf', () => {
    it.each([
        ['a first done row', 'done', undefined, false, 12],
        ['a first live row', 'running', undefined, false, 8],
        ['a first cancelled row', 'cancelled', undefined, false, 8],
        ['a first done row of a tight page', 'done', undefined, true, 8],
        ['a later live row', 'running', 'running', false, 12],
        ['a later done row', 'done', 'paused', false, 12],
        ['a cancelled row', 'cancelled', 'running', false, 8],
        ['a cancelled row after a done row', 'cancelled', 'done', false, 12],
        ['a done row of a tight page', 'done', 'running', true, 8],
        ['a done row after a done row there', 'done', 'done', true, 12],
        ['a live row of a tight page', 'paused', 'running', true, 12],
    ] as const)('puts the right space above %s', (_, kind, previous, narrowest, pad) => {
        expect(trayRowPadOf(kind, previous, narrowest)).toBe(pad);
    });
});
