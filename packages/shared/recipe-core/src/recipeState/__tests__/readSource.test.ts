/** What a reader sees for a stored source. The expected rows are written by hand, never read from the code under test. */
import { describe, expect, it } from 'vitest';

import type { StoredSource } from '../originCodec.js';
import { readSourceOf } from '../readSource.js';

describe('readSourceOf', () => {
    it('reads a public version as a recipe with no stated source', () => {
        expect(readSourceOf({ sourceType: 'commise_written', sourceKind: null, statementKind: null })).toEqual({
            sourceType: 'user_created',
            sourceKind: null,
            statementKind: null,
        });
    });

    it.each<StoredSource>([
        { sourceType: 'user_created', sourceKind: null, statementKind: null },
        { sourceType: 'user_created', sourceKind: null, statementKind: 'authored' },
        { sourceType: 'user_created', sourceKind: null, statementKind: 'fromPerson' },
        { sourceType: 'imported_public', sourceKind: null, statementKind: null },
        { sourceType: 'imported_public', sourceKind: 'public_web', statementKind: 'source' },
        { sourceType: 'imported_physical', sourceKind: 'book', statementKind: 'source' },
        { sourceType: 'imported_paid', sourceKind: 'paid_site', statementKind: 'source' },
    ])('reads $sourceType $sourceKind $statementKind as it is stored', (stored) => {
        expect(readSourceOf(stored)).toEqual(stored);
    });
});
