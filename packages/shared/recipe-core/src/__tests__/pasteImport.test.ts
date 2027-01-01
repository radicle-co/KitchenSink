import { describe, expect, it } from 'vitest';

import { PASTE_IMPORT_MODES, PASTE_IMPORT_SCOPE, pasteImportAllowed } from '../pasteImport.js';

describe('pasteImportAllowed', () => {
    const NONE: readonly string[] = [];
    const OTHER = ['recipes:import:public'];
    const HELD = [PASTE_IMPORT_SCOPE];

    it('names the three modes and the signed grant', () => {
        expect(PASTE_IMPORT_MODES).toStrictEqual(['closed', 'granted', 'open']);
        expect(PASTE_IMPORT_SCOPE).toBe('recipes:import:paste');
    });

    it.each([
        ['closed', 'no scope', NONE, false],
        ['closed', 'another scope', OTHER, false],
        ['closed', 'the grant', HELD, false],
        ['granted', 'no scope', NONE, false],
        ['granted', 'another scope', OTHER, false],
        ['granted', 'the grant', HELD, true],
        ['open', 'no scope', NONE, true],
        ['open', 'another scope', OTHER, true],
        ['open', 'the grant', HELD, true],
    ] as const)('mode %s with %s: %s', (mode, _label, scopes, allowed) => {
        expect(pasteImportAllowed(mode, scopes)).toBe(allowed);
    });
});
