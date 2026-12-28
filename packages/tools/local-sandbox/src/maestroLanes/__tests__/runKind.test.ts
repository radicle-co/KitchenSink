import { describe, expect, it } from 'vitest';

import { gateFieldsOf, runKindOf } from '../runKind.js';

describe('runKindOf', () => {
    it.each([
        // mutant: a diagnosis run over named flows recorded as one-off, or a named run recorded as a tier
        ['diagnosis', { selection: ['a'], oneOffs: ['b'] }, 'diagnosis'],
        ['diagnosis', { selection: 'all' }, 'diagnosis'],
        ['ready', { selection: 'all', oneOffs: ['b'] }, 'oneOff'],
        ['ready', { selection: ['a'] }, 'oneOff'],
        ['ready', { selection: 'all' }, 'tier'],
        ['ready', { selection: 'changed' }, 'tier'],
        // mutant: a run at another text size or locale recorded as a tier, which can be evidence and gets no stamp
        ['ready', { selection: 'all', textSize: 'largest' }, 'oneOff'],
        ['ready', { selection: 'all', locale: 'en-GB' }, 'oneOff'],
        ['ready', { selection: 'all', textSize: 'default', locale: 'default' }, 'tier'],
        // mutant: an iPad run recorded as a tier, which would be read as iOS device evidence (po 2026-12-27)
        ['ready', { selection: 'all', iosDevice: 'ipad' }, 'oneOff'],
        ['ready', { selection: 'all', iosDevice: 'iphone' }, 'tier'],
        // mutant: a pass at another size recorded as a tier, which would prove the default phone
        ['ready', { selection: 'all', iosDevice: 'iphone-se' }, 'oneOff'],
        ['ready', { selection: 'all', androidDevice: 'phone-320x568' }, 'oneOff'],
        ['ready', { selection: 'all', androidDevice: 'phone-360x640' }, 'oneOff'],
        ['ready', { selection: 'all', androidDevice: 'phone' }, 'tier'],
    ] as const)('for a %s verdict and %o gives %s', (verdict, args, kind) => {
        expect(runKindOf(verdict, { iosDevice: 'iphone', androidDevice: 'phone', ...args })).toBe(kind);
    });
});

describe('gateFieldsOf', () => {
    it('names the pull request of a ready run, and the reason of a diagnosis run', () => {
        const head = 'a'.repeat(40);

        expect(gateFieldsOf({ kind: 'ready', head, pr: 692, baseRefOid: head })).toEqual({ pr: 692 });
        expect(gateFieldsOf({ kind: 'diagnosis', head, reason: 'why' })).toEqual({ diagnosisReason: 'why' });
    });
});
