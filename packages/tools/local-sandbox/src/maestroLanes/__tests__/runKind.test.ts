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
    ] as const)('for a %s verdict and %o gives %s', (verdict, args, kind) => {
        expect(runKindOf(verdict, args)).toBe(kind);
    });
});
