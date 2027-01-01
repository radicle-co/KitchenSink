/**
 * What the server keeps of a pasted page's evidence (T078, T181, T182): a bad value is `unread` (the key is missing), never
 * an error, and never the cook's import. Only the paste's digest and the shape of the parts are refused.
 */
import { describe, expect, it } from 'vitest';

import { SOURCE_LINK_MAX_LENGTH } from '@kitchensink/recipe-core';

import { pasteEvidenceSchema } from '../../recipes/import.schema.js';

const DIGEST = 'a'.repeat(64);
const NUL = String.fromCodePoint(0);
const LONE = String.fromCharCode(0xd800);

/** The page a request's evidence keeps, as the jsonb column reads it back (a missing key stays missing). */
function held(page: Record<string, unknown>): Record<string, unknown> {
    const evidence = pasteEvidenceSchema.parse({ pasteDigest: DIGEST, page });

    return (JSON.parse(JSON.stringify(evidence)) as { page: Record<string, unknown> }).page;
}

/** The credit the request keeps. */
const heldCredit = (credit: Record<string, unknown>) => held({ credit })['credit'];

describe('the payment, as one of three answers', () => {
    it.each([
        ['free', { payment: 'free' }, { payment: 'free' }],
        ['paid', { payment: 'paid' }, { payment: 'paid' }],
        ['metered', { payment: 'metered' }, { payment: 'metered' }],
        ['looked and found nothing', { payment: null }, { payment: null }],
        ['never looked', {}, {}],
        ['a value we do not know', { payment: 'maybe' }, {}],
    ])('%s', (_name, page, expected) => {
        expect(held(page)).toStrictEqual(expected);
    });
});

describe.each(['publisherOptOut', 'aiOptOut'])('the %s opt-out', (field) => {
    it.each([
        ['stated', true, { [field]: true }],
        ['absent', null, { [field]: null }],
        ['false, which no page states', false, {}],
        ['a word', 'yes', {}],
    ])('%s', (_name, value, expected) => {
        expect(held({ [field]: value })).toStrictEqual(expected);
    });
});

describe('the licence', () => {
    it.each([
        ['a text', 'https://creativecommons.org/licenses/by/4.0/'],
        ['at the limit', 'x'.repeat(500)],
        ['none stated', null],
    ])('%s is kept', (_name, licence) => {
        expect(held({ licence })).toStrictEqual({ licence });
    });

    it.each([
        ['one over the limit', 'x'.repeat(501)],
        ['a number', 5],
        ['blank', '   '],
        ['with a NUL', `a${NUL}`],
        ['with a lone surrogate', `a${LONE}`],
    ])('%s is unread', (_name, licence) => {
        expect(held({ licence })).toStrictEqual({});
    });
});

describe('the publication date is the calendar day that the page writes', () => {
    it.each([
        ['a date', '2026-03-01', '2026-03-01'],
        ['a date with a time and an offset', '2026-12-31T23:30:00-05:00', '2026-12-31'],
        ['a date with a time in UTC', '2026-12-31T23:30:00Z', '2026-12-31'],
        ['a date with a local time', '2026-12-31T23:30', '2026-12-31'],
        ['none stated', null, null],
    ])('%s', (_name, publishedOn, expected) => {
        expect(held({ publishedOn })).toStrictEqual({ publishedOn: expected });
    });

    it.each(['next Tuesday', '2026-02-30', '2026-02-30T10:00:00Z', '2026-3-1', '2026-03-01 and more', 20260301])(
        '%s is unread',
        (publishedOn) => {
            expect(held({ publishedOn })).toStrictEqual({});
        },
    );
});

describe('the credit, each part on its own', () => {
    const LIMITS = [
        ['publisher', 500],
        ['copyrightNotice', 1_000],
        ['copyrightHolder', 500],
    ] as const;

    it.each(LIMITS)('%s is kept at %i characters and dropped above it', (part, limit) => {
        expect(heldCredit({ [part]: 'x'.repeat(limit) })).toStrictEqual({ [part]: 'x'.repeat(limit) });
        expect(heldCredit({ [part]: 'x'.repeat(limit + 1) })).toStrictEqual({});
    });

    it.each(LIMITS)('a bad %s does not cost the other parts', (part) => {
        expect(heldCredit({ [part]: `a${NUL}`, authors: ['Ann'] })).toStrictEqual({ authors: ['Ann'] });
    });

    it('takes ten authors and drops eleven, whole', () => {
        const ten = Array.from({ length: 10 }, (_value, index) => `Ann ${String(index)}`);

        expect(heldCredit({ authors: ten })).toStrictEqual({ authors: ten });
        expect(heldCredit({ authors: [...ten, 'Bob'] })).toStrictEqual({});
    });

    it('counts the separators between names against 2,000 characters', () => {
        // Four names of 499 and the three separators make 1,999; of 500, 2,003.
        const fit = Array.from({ length: 4 }, () => 'x'.repeat(499));
        const over = Array.from({ length: 4 }, () => 'x'.repeat(500));
        const tenLong = Array.from({ length: 10 }, () => 'x'.repeat(200));

        expect(heldCredit({ authors: fit })).toStrictEqual({ authors: fit });
        expect(heldCredit({ authors: over })).toStrictEqual({});
        expect(heldCredit({ authors: tenLong })).toStrictEqual({});
    });

    it.each([
        ['an empty list', []],
        ['a blank name', ['Ann', ' ']],
        ['a long name', ['x'.repeat(501)]],
        ['a name with a NUL', [`a${NUL}`]],
        ['a name with a lone surrogate', [`a${LONE}`]],
        ['not a list', 'Ann'],
        ['null', null],
    ])('%s makes no author list', (_name, authors) => {
        expect(heldCredit({ authors })).toStrictEqual({});
    });
});

describe('the address and the language have two answers: a value, or none', () => {
    it.each([
        ['a web address', 'https://example.com/pie?utm_source=a', 'https://example.com/pie?utm_source=a'],
        ['one the link reader re-reads differently', 'https://example.com/(x/../y)', 'https://example.com/y)'],
    ])('keeps %s as the link reader answers it', (_name, address, expected) => {
        expect(held({ address })).toStrictEqual({ address: expected });
    });

    it.each([
        'http://localhost/x',
        'javascript:alert(1)',
        'https://commise.app/recipes/1',
        `https://example.com/${'x'.repeat(SOURCE_LINK_MAX_LENGTH)}`,
        'not an address',
        null,
    ])('keeps no address for %s', (address) => {
        expect(held({ address })).toStrictEqual({});
    });

    it.each([
        ['it-IT', 'it-IT'],
        ['  it-IT  ', 'it-IT'],
        ['x'.repeat(35), 'x'.repeat(35)],
        ['zh_Hans', 'zh_Hans'],
    ])('keeps the language %s', (language, expected) => {
        expect(held({ language })).toStrictEqual({ language: expected });
    });

    it.each(['x'.repeat(36), '', '   ', 'x'.repeat(5_000), `en${NUL}`, 5, null])(
        'keeps no language for %s',
        (language) => {
            expect(held({ language })).toStrictEqual({});
        },
    );
});

describe('what is refused', () => {
    const refuses = (value: unknown) => {
        expect(pasteEvidenceSchema.safeParse(value).success).toBe(false);
    };

    it.each([
        ['no digest', { page: { address: 'https://example.com/a' } }],
        ['a short digest', { pasteDigest: 'a'.repeat(63) }],
        ['a long digest', { pasteDigest: 'a'.repeat(65) }],
        ['an upper-case digest', { pasteDigest: 'A'.repeat(64) }],
        ['a key that no page states', { pasteDigest: DIGEST, paidSite: true }],
        ['an unknown key in the page', { pasteDigest: DIGEST, page: { somethingElse: 1 } }],
        ['an unknown key in the credit', { pasteDigest: DIGEST, page: { credit: { other: 'x' } } }],
        ['a page that is no object', { pasteDigest: DIGEST, page: 'x' }],
        ['a credit that is no object', { pasteDigest: DIGEST, page: { credit: 'x' } }],
        ['a credit that is null', { pasteDigest: DIGEST, page: { credit: null } }],
        ['evidence that is no object', 'x'],
    ])('%s', (_name, evidence) => {
        refuses(evidence);
    });

    it('takes a digest alone: every fact is unread', () => {
        expect(pasteEvidenceSchema.parse({ pasteDigest: DIGEST })).toStrictEqual({ pasteDigest: DIGEST });
    });
});
