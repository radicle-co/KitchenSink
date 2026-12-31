import { describe, expect, it } from 'vitest';

import { paidPublicEligibility, type PaidPublicEligibility, type SourceFacts } from '../sourceClassification.js';

const TODAY = '2026-12-31';

const on = (day: string): { readonly now: () => number } => ({ now: () => Date.parse(`${day}T23:59:59.999Z`) });

/** A page that was read and states none of the signals. */
const READ: SourceFacts = { payment: null, publisherOptOut: null, aiOptOut: null, paidSignature: null };
const PAID: SourceFacts = { ...READ, payment: 'paid' };

const ALLOWED: PaidPublicEligibility = { kind: 'allowed' };
const UNKNOWN: PaidPublicEligibility = { kind: 'unknown' };
const recent = (holdEndsOn: string): PaidPublicEligibility => ({ kind: 'refused', reason: 'paidRecent', holdEndsOn });

const ROWS: readonly (readonly [string, SourceFacts, PaidPublicEligibility])[] = [
    ['every signal read, none stated', READ, ALLOWED],
    ['a free page', { ...READ, payment: 'free' }, ALLOWED],
    ['no fact at all', {}, UNKNOWN],
    ['the payment not read', { publisherOptOut: null, aiOptOut: null, paidSignature: null }, UNKNOWN],
    ["the publisher's opt-out not read", { payment: null, aiOptOut: null, paidSignature: null }, UNKNOWN],
    ['the AI opt-out not read', { payment: null, publisherOptOut: null, paidSignature: null }, UNKNOWN],
    ['the signature not read', { payment: null, publisherOptOut: null, aiOptOut: null }, UNKNOWN],
    ['an old paid page', { ...PAID, publishedOn: '2025-01-15' }, ALLOWED],
    ['a paid page five months old', { ...PAID, publishedOn: '2026-07-31' }, recent('2027-01-31')],
    [
        'a metered page five months old',
        { ...PAID, payment: 'metered', publishedOn: '2026-07-31' },
        recent('2027-01-31'),
    ],
    ['a young paid page with the rest unread', { payment: 'paid', publishedOn: '2026-07-31' }, recent('2027-01-31')],
    ['an old paid page with the rest unread', { payment: 'paid', publishedOn: '2025-01-15' }, UNKNOWN],
    ['no page date: the first import counts', { ...PAID, firstImportedOn: '2025-01-15' }, ALLOWED],
    [
        'the page date wins over the first import',
        { ...PAID, publishedOn: '2026-12-01', firstImportedOn: '2025-01-15' },
        recent('2027-06-01'),
    ],
    ['no date at all: today is the start', PAID, recent('2027-06-30')],
    [
        'a date in the future is not read',
        { ...PAID, publishedOn: '2027-01-01', firstImportedOn: '2025-01-15' },
        ALLOWED,
    ],
    ['a day that no month has is not read', { ...PAID, publishedOn: '2025-02-31' }, recent('2027-06-30')],
    ['a date with a time is not read', { ...PAID, publishedOn: '2025-01-15T00:00:00Z' }, recent('2027-06-30')],
];

describe('paidPublicEligibility', () => {
    it.each(ROWS)('%s', (_name, facts, expected) => {
        expect(paidPublicEligibility(facts, on(TODAY))).toEqual(expected);
    });

    it.each(['publisherOptOut', 'aiOptOut'] as const)('refuses a stated %s on every source', (key) => {
        const expected = { kind: 'refused', reason: key };

        expect(paidPublicEligibility({ [key]: true }, on(TODAY))).toEqual(expected);
        expect(paidPublicEligibility({ ...READ, payment: 'free', [key]: true }, on(TODAY))).toEqual(expected);
        expect(paidPublicEligibility({ ...PAID, publishedOn: TODAY, [key]: true }, on(TODAY))).toEqual(expected);
    });

    it.each(['paid', 'metered'] as const)('refuses a signature recipe on a %s page, whatever its age', (payment) => {
        const page: SourceFacts = { ...READ, payment, paidSignature: true, publishedOn: '2020-01-01' };
        const expected = { kind: 'refused', reason: 'paidSignature' };

        expect(paidPublicEligibility(page, on(TODAY))).toEqual(expected);
        expect(paidPublicEligibility({ ...page, publishedOn: TODAY }, on(TODAY))).toEqual(expected);
    });

    it.each([
        ['on a free page', { ...READ, payment: 'free', paidSignature: true }, ALLOWED],
        ['on a page that states no payment', { ...READ, paidSignature: true }, ALLOWED],
        ['when the payment was not read', { publisherOptOut: null, aiOptOut: null, paidSignature: true }, UNKNOWN],
    ] as const)('does not refuse a signature recipe %s', (_name, facts, expected) => {
        expect(paidPublicEligibility(facts, on(TODAY))).toEqual(expected);
    });

    it("gives the publisher's opt-out before the AI opt-out before the signature", () => {
        const all: SourceFacts = { payment: 'paid', publisherOptOut: true, aiOptOut: true, paidSignature: true };

        expect(paidPublicEligibility(all, on(TODAY))).toMatchObject({ reason: 'publisherOptOut' });
        expect(paidPublicEligibility({ ...all, publisherOptOut: false }, on(TODAY))).toMatchObject({
            reason: 'aiOptOut',
        });
    });

    it.each([
        ['2026-03-15', '2026-09-15'],
        ['2026-08-30', '2027-02-28'],
        ['2026-08-31', '2027-02-28'],
        ['2027-08-31', '2028-02-29'],
        ['2028-02-29', '2028-08-29'],
    ])('holds a page of %s until %s and allows it on that day', (publishedOn, holdEndsOn) => {
        const dayBefore = new Date(Date.parse(holdEndsOn) - 1).toISOString().slice(0, 10);
        const page = { ...PAID, publishedOn };

        expect(paidPublicEligibility(page, on(dayBefore))).toEqual(recent(holdEndsOn));
        expect(paidPublicEligibility(page, on(holdEndsOn))).toEqual(ALLOWED);
    });
});
