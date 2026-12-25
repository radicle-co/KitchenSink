import { describe, expect, it } from 'vitest';

import { runKindOf } from '../runKind.js';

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
    ] as const)('for a %s verdict and %o gives %s', (verdict, args, kind) => {
        expect(runKindOf(verdict, args)).toBe(kind);
    });
});
