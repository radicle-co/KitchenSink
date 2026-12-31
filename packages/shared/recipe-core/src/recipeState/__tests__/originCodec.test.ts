/**
 * The origin codec (ADR-0104 Decision 2, KTD1/KTD5/KTD7 of the origin expand plan). The expected table below is the literal of
 * the plan's KTD1, written here by hand and never read from the code under test.
 */
import { describe, expect, it } from 'vitest';

import { PRIVATE_ONLY_SOURCE_KEYS_JSON } from '../../sourceRules.js';
import {
    ORIGIN_STORED_SOURCE,
    UnmappedOriginError,
    decodeOrigin,
    encodeOrigin,
    isUnmappedOriginError,
    type OriginSource,
    type StoredSource,
} from '../originCodec.js';
import { Origin } from '../recipeStateValues.js';

const PRODUCIBLE: readonly (readonly [string, OriginSource])[] = [
    ['unstated', { sourceType: 'user_created', sourceKind: null, statementKind: null }],
    ['own', { sourceType: 'user_created', sourceKind: null, statementKind: 'authored' }],
    ['person', { sourceType: 'user_created', sourceKind: null, statementKind: 'fromPerson' }],
    ['publicDomain', { sourceType: 'imported_public', sourceKind: null, statementKind: null }],
    ['webPage', { sourceType: 'imported_public', sourceKind: 'public_web', statementKind: 'source' }],
    ['book', { sourceType: 'imported_physical', sourceKind: 'book', statementKind: 'source' }],
    ['paidSite', { sourceType: 'imported_paid', sourceKind: 'paid_site', statementKind: 'source' }],
];
const COMMISE_WRITTEN: StoredSource = { sourceType: 'commise_written', sourceKind: null, statementKind: null };
const VALUE_OF: Readonly<Record<string, string>> = Origin;

describe('ORIGIN_STORED_SOURCE', () => {
    it('equals the KTD1 table, row for row', () => {
        const actual = Object.fromEntries(
            Object.entries(ORIGIN_STORED_SOURCE).map(([name, row]) => [VALUE_OF[name], row]),
        );

        expect(actual).toEqual({ ...Object.fromEntries(PRODUCIBLE), commiseWritten: COMMISE_WRITTEN });
    });
});

describe('encodeOrigin / decodeOrigin', () => {
    it.each(PRODUCIBLE)('round-trips %s', (origin, stored) => {
        expect(encodeOrigin(stored)).toBe(origin);
        expect(decodeOrigin(origin)).toEqual(stored);
    });

    it('refuses the two legacy shapes, which are mapped in SQL and never produced', () => {
        expect(() => encodeOrigin({ sourceType: 'imported_physical', sourceKind: null, statementKind: null })).toThrow(
            UnmappedOriginError,
        );
        expect(() => encodeOrigin({ sourceType: 'imported_paid', sourceKind: null, statementKind: null })).toThrow(
            UnmappedOriginError,
        );
    });

    it('never puts a person-bearing field of a wider input into the refusal value', () => {
        const wider = {
            sourceType: 'user_created',
            sourceKind: 'book',
            statementKind: 'source',
            sourceAttribution: 'Aunt Maria',
            sourceUrl: 'https://example.test/maria',
        } as const;

        const refusal = (() => {
            try {
                return encodeOrigin(wider);
            } catch (error) {
                return error;
            }
        })();

        if (!isUnmappedOriginError(refusal)) {
            throw new Error('encodeOrigin must refuse this shape');
        }

        expect(refusal.value).not.toContain('Maria');
        expect(refusal.value).not.toContain('example.test');
        expect(refusal.value).toContain('"sourceKind":"book"');
    });

    it('refuses commise_written on write: it is a storage value 003B writes, never a shape this release produces (KTD7)', () => {
        // Reason for the cast: the domain `OriginSource` cannot name `commise_written` (KTD6), which is the point of this row; a
        // caller that reaches the codec with one anyway must be refused.
        const stored = ORIGIN_STORED_SOURCE.ORIGIN_COMMISE_WRITTEN as unknown as OriginSource;

        expect(() => encodeOrigin(stored)).toThrow(UnmappedOriginError);
    });

    it('refuses a shape no CHECK accepts', () => {
        expect(() => encodeOrigin({ sourceType: 'user_created', sourceKind: 'book', statementKind: 'source' })).toThrow(
            UnmappedOriginError,
        );
        expect(() => encodeOrigin({ sourceType: 'imported_public', sourceKind: 'book', statementKind: null })).toThrow(
            UnmappedOriginError,
        );
    });

    it('reads commiseWritten as a recipe with no stated source', () => {
        expect(decodeOrigin('commiseWritten')).toEqual({
            sourceType: 'user_created',
            sourceKind: null,
            statementKind: null,
        });
    });

    it('refuses an unknown origin', () => {
        expect(() => decodeOrigin('unknown')).toThrow(UnmappedOriginError);
        expect(() => decodeOrigin('')).toThrow(UnmappedOriginError);
    });

    it('carries the custom-error convention', () => {
        const error = new UnmappedOriginError('x', 'v');

        expect(isUnmappedOriginError(error)).toBe(true);
        expect(isUnmappedOriginError(new Error('x'))).toBe(false);
        expect(error.value).toBe('v');
        expect(error).toBeInstanceOf(Error);
    });
});

describe('the held-set tripwire (KTD6)', () => {
    it("equals main's literal, so the keys the read rule binds do not move in this release", () => {
        expect(PRIVATE_ONLY_SOURCE_KEYS_JSON).toBe(
            '["imported_public:public_web","imported_physical:public_web","imported_physical:book","imported_physical:paid_site","imported_physical:","imported_paid:public_web","imported_paid:book","imported_paid:paid_site","imported_paid:"]',
        );
    });
});
