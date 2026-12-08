/**
 * The ONE offer rule (decisions/0138, staff review item 3): the "Time ..." offer shows only while no timer is live, of
 * any recipe. `offerShownWithout` answers it for the list as it is, or as it will be once one timer is gone. Mutation
 * lens: a rule that ignores the excluded id fails the "gone" rows; one that counts the Undo slot or a held entry fails
 * the "undo" row.
 */
import { timerOrder } from '@kitchensink/cooking-core';
import type { ActiveTimer } from '@kitchensink/cooking-core';
import { describe, expect, it } from 'vitest';

import { offerShownWithout } from '../timerDockView.js';

const timer = (id: string): Extract<ActiveTimer, { kind: 'running' }> => ({
    id,
    run: 1,
    kind: 'running',
    recipeId: 'r1',
    stepIndex: 0,
    stepDigest: 'd',
    ordinal: 1,
    label: undefined,
    origin: { kind: 'added' },
    durationMs: 60_000,
    endsAt: 60_000,
});

describe('offerShownWithout', () => {
    it('shows with no timer', () => {
        expect(offerShownWithout(timerOrder({ timers: [], undo: undefined }))).toBe(true);
    });

    it('hides while a timer is live', () => {
        expect(offerShownWithout(timerOrder({ timers: [timer('a')], undo: undefined }))).toBe(false);
    });

    it('shows when the only live timer is the one going away', () => {
        expect(offerShownWithout(timerOrder({ timers: [timer('a')], undo: undefined }), 'a')).toBe(true);
    });

    it('hides when another timer stays live after the one going away', () => {
        expect(offerShownWithout(timerOrder({ timers: [timer('a'), timer('b')], undo: undefined }), 'a')).toBe(false);
    });

    it('is not held back by the Undo slot', () => {
        expect(offerShownWithout(timerOrder({ timers: [], undo: timer('u') }))).toBe(true);
    });
});
