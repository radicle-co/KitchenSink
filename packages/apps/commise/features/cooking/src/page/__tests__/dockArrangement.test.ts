/**
 * Which body the dock takes (spec sections 4 and 17).
 *
 * Mutation lens: stack the open section over the buttons of a one-row dock, give it the closed section's width, or put
 * a space above buttons that stand beside a section, and a row fails.
 */
import { describe, expect, it } from 'vitest';

import { dockArrangement } from '../dockArrangement.js';

const at = (width: number, height: number) => ({ width, height, scale: 1 });

describe('dockArrangement', () => {
    it.each([
        ['upright', at(390, 844), false, { body: 'body', footTop: 20 }],
        ['sideways', at(844, 390), false, { body: 'openRow', footTop: undefined, sectionWidth: 448 }],
        ['a desktop', at(1280, 800), false, { body: 'openRow', footTop: undefined }],
        ['narrow sideways', at(667, 375), true, { body: 'openStack', footTop: 8 }],
    ])('places an open section %s', (_name, room, headingBeside, expected) => {
        expect(dockArrangement(room, { kind: 'open' }, headingBeside)).toMatchObject(expected);
    });

    it.each([
        [at(844, 390), 'ringing'],
        [at(1280, 800), 'ringing'],
        [at(390, 844), 'paperRaised'],
    ])('rings the whole dock where it is one row (%o)', (room, ground) => {
        expect(dockArrangement(room, { kind: 'closed', bar: { kind: 'ringing' } }, false).ground).toBe(ground);
    });

    it.each([at(390, 844), at(844, 390), at(1280, 800)])('keeps one body while no section is open (%o)', (room) => {
        expect(dockArrangement(room, { kind: 'none' }, false).body).toBe('body');
        expect(dockArrangement(room, { kind: 'closed', bar: { kind: 'counting' } }, false).body).toBe('body');
    });
});
