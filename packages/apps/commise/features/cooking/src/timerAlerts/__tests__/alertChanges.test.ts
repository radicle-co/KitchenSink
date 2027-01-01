import type { ActiveTimer } from '@kitchensink/cooking-core';
import { describe, expect, it } from 'vitest';

import { alertChanges } from '../alertChanges.js';
import { makeActiveTimer, makePhoneAlert } from '../__fixtures__/makeAlertTimer.js';

const NONE = new Map();
const running = makeActiveTimer({ kind: 'running', endsAt: 60_000 });
const alert = makePhoneAlert({ endsAt: 60_000 });
const setHere = new Map([[alert.id, alert]]);

describe('alertChanges', () => {
    it('sets the alert of a running timer that has none', () => {
        expect(alertChanges([running], [], NONE, true)).toEqual({ set: [{ timer: running }], cancel: [] });
    });

    it('does nothing when the alert this process set is still right', () => {
        expect(alertChanges([running], [alert], setHere, true)).toEqual({ set: [], cancel: [] });
    });

    it('cancels an alert of another id and sets the running timer its own', () => {
        const other = makePhoneAlert({ id: 'other', endsAt: 60_000 });

        expect(alertChanges([running], [other], NONE, true)).toEqual({ set: [{ timer: running }], cancel: ['other'] });
    });

    it('sets again an alert that this process set and the phone no longer lists', () => {
        expect(alertChanges([running], [], setHere, true)).toStrictEqual({ set: [{ timer: running }], cancel: [] });
    });

    it('sets again, with the words the phone has, an alert this process did not set', () => {
        expect(alertChanges([running], [alert], NONE, true)).toEqual({
            set: [{ timer: running, listed: alert }],
            cancel: [],
        });
    });

    it.each([
        { name: 'another end', timer: makeActiveTimer({ kind: 'running', endsAt: 90_000 }) },
        { name: 'another run', timer: makeActiveTimer({ kind: 'running', endsAt: 60_000, run: 2 }) },
    ])('replaces, with new words and no cancel, an alert with $name', ({ timer }) => {
        expect(alertChanges([timer], [alert], setHere, true)).toEqual({ set: [{ timer }], cancel: [] });
    });

    it.each<{ name: string; timers: ActiveTimer[] }>([
        { name: 'gone', timers: [] },
        { name: 'paused', timers: [makeActiveTimer({ kind: 'paused', remainingMs: 10 })] },
        { name: 'ringing at another run', timers: [makeActiveTimer({ kind: 'ringing', endedAt: 1, run: 2 })] },
    ])('cancels the alert of a timer that is $name, also while away', ({ timers }) => {
        expect(alertChanges(timers, [alert], setHere, false)).toEqual({ set: [], cancel: [alert.id] });
    });

    it.each(['ringing', 'endedAway'] as const)('leaves a %s timer at its own run alone until in front', (kind) => {
        const ended = makeActiveTimer({ kind, endedAt: 60_000 });

        expect(alertChanges([ended], [alert], setHere, false).cancel).toEqual([]);
        expect(alertChanges([ended], [alert], setHere, true).cancel).toEqual([alert.id]);
    });
});
