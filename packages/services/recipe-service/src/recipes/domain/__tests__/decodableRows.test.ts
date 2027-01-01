import { describe, expect, it } from 'vitest';

import { decodeOrigin } from '@kitchensink/recipe-core/recipe-state';

import { decodableRows, unreadableOriginLine } from '../decodableRows.js';

const decode = (row: { readonly id: string; readonly origin: string }): string => {
    decodeOrigin(row.origin);

    return row.id;
};

describe('decodableRows', () => {
    it('reads the rows it can, in order, and hands back the ones it cannot', () => {
        const rows = [
            { id: 'a', origin: 'own' },
            { id: 'b', origin: 'noSuchOrigin' },
            { id: 'c', origin: 'commiseWritten' },
        ];

        expect(decodableRows(rows, decode)).toEqual({ read: ['a', 'c'], skipped: [rows[1]] });
    });

    it.each([new TypeError('not an origin fault'), new Error('not an origin fault')])('lets %o go on', (fault) => {
        expect(() =>
            decodableRows([{}], () => {
                throw fault;
            }),
        ).toThrow(fault);
    });
});

describe('unreadableOriginLine', () => {
    it('names the recipe and the stored origin', () => {
        expect(unreadableOriginLine({ id: 'r-1', origin: 'noSuchOrigin' })).toBe(
            'Recipe r-1 has an origin this release cannot read: noSuchOrigin',
        );
    });
});
