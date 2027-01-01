/**
 * How the stored evidence column reads back (`storedPasteEvidenceSchema`): what the request kept comes back as it was, an
 * unknown key is ignored, and a broken value of a known key does not read.
 */
import { describe, expect, it } from 'vitest';

import { pasteEvidenceSchema, storedPasteEvidenceSchema } from '../../recipes/import.schema.js';

const DIGEST = 'a'.repeat(64);

const FULL_PAGE = {
    address: 'https://example.com/y)',
    payment: 'metered',
    publisherOptOut: true,
    aiOptOut: null,
    licence: 'https://creativecommons.org/licenses/by/4.0/',
    publishedOn: '2026-01-31',
    credit: {
        authors: ['A. Cook'],
        publisher: 'Example',
        copyrightNotice: '(c) Example',
        copyrightHolder: 'Example',
    },
    language: 'en-US',
};

describe('storedPasteEvidenceSchema', () => {
    it.each([
        ['every fact', { pasteDigest: DIGEST, page: FULL_PAGE }],
        ['a page with nothing read', { pasteDigest: DIGEST, page: {} }],
        [
            'a page that says nothing',
            { pasteDigest: DIGEST, page: { payment: null, licence: null, publishedOn: null } },
        ],
        ['no page', { pasteDigest: DIGEST }],
    ])('reads back %s as held', (_name, held) => {
        expect(storedPasteEvidenceSchema.parse(held)).toStrictEqual(held);
    });

    it('reads back what the request keeps', () => {
        const kept = pasteEvidenceSchema.parse({
            pasteDigest: DIGEST,
            page: { address: 'https://example.com/r', publishedOn: '2026-01-31T10:00:00Z', language: ' fr ' },
        });
        const held: unknown = JSON.parse(JSON.stringify(kept));

        expect(storedPasteEvidenceSchema.parse(held)).toStrictEqual(held);
    });

    it('ignores a key it does not know', () => {
        const parsed = storedPasteEvidenceSchema.parse({
            pasteDigest: DIGEST,
            later: 1,
            page: { later: 2, credit: { later: 3 } },
        });

        expect(parsed).toStrictEqual({ pasteDigest: DIGEST, page: { credit: {} } });
    });

    it.each([
        ['a short digest', { pasteDigest: 'a' }],
        ['a payment it does not know', { pasteDigest: DIGEST, page: { payment: 'maybe' } }],
        ['a false opt-out', { pasteDigest: DIGEST, page: { aiOptOut: false } }],
        ['a day that is no day', { pasteDigest: DIGEST, page: { publishedOn: '2026-02-30' } }],
        ['a page that is no object', { pasteDigest: DIGEST, page: 'x' }],
        ['no digest', { page: {} }],
        ['an address that is no URL', { pasteDigest: DIGEST, page: { address: 'not a url' } }],
    ])('does not read %s', (_name, held) => {
        expect(storedPasteEvidenceSchema.safeParse(held).success).toBe(false);
    });
});
