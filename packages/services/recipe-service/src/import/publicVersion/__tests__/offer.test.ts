import { describe, expect, it } from 'vitest';

import type { PublicVersionOffer } from '../../../recipes/publicVersion.schema.js';
import { listCovers } from '../../domain/sourceLists.js';
import type { SourceFacts, SourceLists } from '../../domain/sourceClassification.js';
import { makeOfferFacts } from '../__fixtures__/makeOfferFacts.js';
import { offerOf, publishGate, standingOf, type OfferFacts, type PageHolder } from '../offer.js';

const LISTS: SourceLists = {
    paidSite: new Set(['paid.example']),
    federalPublisher: new Set(['agency.example']),
    honouredLicence: new Set(),
};
const CLOCK = { now: () => Date.UTC(2026, 11, 31) };
const RECENT = '2026-12-01';
const OLD = '2020-01-01';
const RECIPE_ID = '00000000-0000-4000-8000-000000000001';

/** A page that was read, on which nothing is stated. */
const NOTHING_STATED: SourceFacts = {
    site: 'plain.example',
    payment: null,
    publisherOptOut: null,
    aiOptOut: null,
    paidSignature: null,
};

/** The offer for a page with these facts, through the classifier and the eligibility rule. */
function offerFor(source: SourceFacts, over: Partial<OfferFacts> = {}): PublicVersionOffer {
    const { credit, eligibility } = standingOf(source, LISTS, listCovers, CLOCK);

    return offerOf(makeOfferFacts({ credit, eligibility, ...over }));
}

const published: PageHolder = { status: 'published', recipeId: RECIPE_ID };

describe('offerOf', () => {
    it.each<[string, SourceFacts, Partial<OfferFacts>, PublicVersionOffer]>([
        ['a free page', NOTHING_STATED, {}, { kind: 'choice', credit: 'free' }],
        [
            'the same page on the paid list',
            { ...NOTHING_STATED, site: 'paid.example' },
            {},
            { kind: 'choice', credit: 'paid' },
        ],
        [
            'a subdomain of a listed site',
            { ...NOTHING_STATED, site: 'www2.paid.example' },
            {},
            { kind: 'choice', credit: 'paid' },
        ],
        ['payment unread', { ...NOTHING_STATED, payment: undefined }, {}, { kind: 'choice', credit: 'paid' }],
        [
            'publisher opt-out unread',
            { ...NOTHING_STATED, publisherOptOut: undefined },
            {},
            { kind: 'choice', credit: 'paid' },
        ],
        ['AI opt-out unread', { ...NOTHING_STATED, aiOptOut: undefined }, {}, { kind: 'choice', credit: 'paid' }],
        ['signature unread', { ...NOTHING_STATED, paidSignature: undefined }, {}, { kind: 'choice', credit: 'paid' }],
        [
            'a paid page past its hold',
            { ...NOTHING_STATED, payment: 'paid', publishedOn: OLD },
            {},
            { kind: 'choice', credit: 'paid' },
        ],
        [
            'a recent paid page',
            { ...NOTHING_STATED, payment: 'paid', publishedOn: RECENT },
            {},
            { kind: 'privateOnly', reason: 'paidRecent', holdEndsOn: '2027-06-01' },
        ],
        [
            'a paid page with no date',
            { ...NOTHING_STATED, payment: 'metered' },
            {},
            { kind: 'privateOnly', reason: 'paidRecent' },
        ],
        [
            'a known paid recipe',
            { ...NOTHING_STATED, payment: 'paid', paidSignature: true },
            {},
            { kind: 'privateOnly', reason: 'paidSignature' },
        ],
        [
            'a publisher opt-out',
            { ...NOTHING_STATED, publisherOptOut: true },
            {},
            { kind: 'privateOnly', reason: 'publisherOptOut' },
        ],
        ['an AI opt-out', { ...NOTHING_STATED, aiOptOut: true }, {}, { kind: 'privateOnly', reason: 'aiOptOut' }],
        [
            'an AI opt-out on an open source',
            { ...NOTHING_STATED, site: 'agency.example', aiOptOut: true },
            {},
            { kind: 'privateOnly', reason: 'aiOptOut' },
        ],
        [
            'a publisher opt-out on an open source',
            { ...NOTHING_STATED, site: 'agency.example', publisherOptOut: true },
            {},
            { kind: 'privateOnly', reason: 'publisherOptOut' },
        ],
        [
            'an open source without an opt-out',
            { ...NOTHING_STATED, site: 'agency.example' },
            {},
            { kind: 'choice', credit: 'free' },
        ],
        [
            'an own claimed site with a paid sign keeps its choice',
            {
                ...NOTHING_STATED,
                ownSiteClaim: true,
                payment: 'paid',
                paidSignature: true,
                publishedOn: RECENT,
            },
            {},
            { kind: 'choice', credit: 'free' },
        ],
        [
            'an open source with both opt-outs unread',
            { ...NOTHING_STATED, site: 'agency.example', publisherOptOut: undefined, aiOptOut: undefined },
            {},
            { kind: 'choice', credit: 'free' },
        ],
        [
            'no source address',
            NOTHING_STATED,
            { hasSourceAddress: false },
            { kind: 'privateOnly', reason: 'noSourceAddress' },
        ],
        ['no steps', NOTHING_STATED, { hasSteps: false }, { kind: 'privateOnly', reason: 'noSteps' }],
        ['a spent budget', NOTHING_STATED, { budgetSpent: true }, { kind: 'privateOnly', reason: 'budget' }],
        [
            'an unsupported language',
            NOTHING_STATED,
            { language: 'unsupported' },
            { kind: 'privateOnly', reason: 'languageUnsupported' },
        ],
        [
            'a language not sure',
            NOTHING_STATED,
            { language: 'uncertain' },
            { kind: 'privateOnly', reason: 'languageUncertain' },
        ],
        ['a language not looked at yet', NOTHING_STATED, { language: 'notRead' }, { kind: 'choice', credit: 'free' }],
        [
            'no steps hides a language',
            NOTHING_STATED,
            { hasSteps: false, language: 'uncertain' },
            { kind: 'privateOnly', reason: 'noSteps' },
        ],
        ['the switch off', NOTHING_STATED, { switchOpen: false }, { kind: 'privateOnly', reason: 'switchOff' }],
        [
            'the switch off on a taken page',
            NOTHING_STATED,
            { switchOpen: false, holder: published },
            { kind: 'privateOnly', reason: 'switchOff' },
        ],
        [
            'the switch off, no slot',
            NOTHING_STATED,
            { switchOpen: false, hasSlot: false },
            { kind: 'deadEnd', reason: 'noWrite' },
        ],
        [
            'a published holder',
            NOTHING_STATED,
            { holder: published },
            { kind: 'publicExists', status: 'published', recipeId: RECIPE_ID },
        ],
        [
            'a holder being written',
            NOTHING_STATED,
            { holder: { status: 'writing', recipeId: null } },
            { kind: 'publicExists', status: 'writing', recipeId: null },
        ],
        [
            'a holder in review, no slot',
            NOTHING_STATED,
            { holder: { status: 'inReview', recipeId: null }, hasSlot: false },
            { kind: 'publicExists', status: 'inReview', recipeId: null },
        ],
        [
            'a holder beats a refusal',
            { ...NOTHING_STATED, aiOptOut: true },
            { holder: published },
            { kind: 'publicExists', status: 'published', recipeId: RECIPE_ID },
        ],
        ['no slot, public possible', NOTHING_STATED, { hasSlot: false }, { kind: 'publicOnly', credit: 'free' }],
        [
            'no slot, a recent paid page',
            { ...NOTHING_STATED, payment: 'paid', publishedOn: RECENT },
            { hasSlot: false },
            { kind: 'deadEnd', reason: 'paid' },
        ],
        [
            'no slot, a known paid recipe',
            { ...NOTHING_STATED, payment: 'paid', paidSignature: true },
            { hasSlot: false },
            { kind: 'deadEnd', reason: 'paid' },
        ],
        [
            'no slot, an opt-out on a paid page',
            { ...NOTHING_STATED, payment: 'paid', publisherOptOut: true },
            { hasSlot: false },
            { kind: 'deadEnd', reason: 'noWrite' },
        ],
        [
            'no slot, no steps',
            NOTHING_STATED,
            { hasSlot: false, hasSteps: false },
            { kind: 'deadEnd', reason: 'noWrite' },
        ],
    ])('%s', (_name, source, over, expected) => {
        expect(offerFor(source, over)).toStrictEqual(expected);
    });
});

/** The reasons in the order the cook sees them, written here apart from the product's own rules. */
const ORDER = [
    'switchOff',
    'noSourceAddress',
    'publisherOptOut',
    'aiOptOut',
    'paidSignature',
    'languageUnsupported',
    'languageUncertain',
    'paidRecent',
    'noSteps',
    'budget',
] as const;

type Reason = (typeof ORDER)[number];

const CAUSES: Record<Reason, { source?: SourceFacts; over?: Partial<OfferFacts> }> = {
    switchOff: { over: { switchOpen: false } },
    noSourceAddress: { over: { hasSourceAddress: false } },
    publisherOptOut: { source: { publisherOptOut: true } },
    aiOptOut: { source: { aiOptOut: true } },
    paidSignature: { source: { payment: 'paid', paidSignature: true } },
    languageUnsupported: { over: { language: 'unsupported' } },
    languageUncertain: { over: { language: 'uncertain' } },
    paidRecent: { source: { payment: 'paid', publishedOn: RECENT } },
    noSteps: { over: { hasSteps: false } },
    budget: { over: { budgetSpent: true } },
};

const LANGUAGE_REASONS: readonly Reason[] = ['languageUnsupported', 'languageUncertain'];

const pairs = ORDER.flatMap((first, index) => ORDER.slice(index + 1).map((second) => [first, second] as const)).filter(
    ([first, second]) => !(LANGUAGE_REASONS.includes(first) && LANGUAGE_REASONS.includes(second)),
);

describe('offerOf, two reasons at once', () => {
    it.each(pairs)('%s and %s show one reason', (first, second) => {
        const source = { ...NOTHING_STATED, ...CAUSES[second].source, ...CAUSES[first].source };
        const over = { ...CAUSES[second].over, ...CAUSES[first].over };
        // Without steps there is no language to judge, so `noSteps` is what the cook sees.
        const shown = LANGUAGE_REASONS.includes(first) && second === 'noSteps' ? second : first;

        expect(offerFor(source, over)).toMatchObject({ kind: 'privateOnly', reason: shown });
        expect(offerFor(source, { ...over, hasSlot: false })).toStrictEqual({
            kind: 'deadEnd',
            reason: shown === 'paidSignature' || shown === 'paidRecent' ? 'paid' : 'noWrite',
        });
    });
});

const SIGNALS = ['payment', 'publisherOptOut', 'aiOptOut', 'paidSignature'] as const;

/** Each signal is read clearly, read and not stated, or not read at all. */
const SIGNAL_VALUES = {
    payment: ['paid', null, undefined],
    publisherOptOut: [true, null, undefined],
    aiOptOut: [true, null, undefined],
    paidSignature: [true, null, undefined],
} as const;

/** One value from each list. */
type Row<T> = { [K in keyof T]: T[K] extends readonly (infer V)[] ? V : never };

/** Every combination of one value from each list. */
function product<T extends Record<string, readonly unknown[]>>(lists: T): Row<T>[];
function product(lists: Record<string, readonly unknown[]>): Record<string, unknown>[] {
    return Object.entries(lists).reduce<Record<string, unknown>[]>(
        (rows, [key, values]) => rows.flatMap((row) => values.map((value) => ({ ...row, [key]: value }))),
        [{}],
    );
}

const HOLDERS: readonly (PageHolder | undefined)[] = [undefined, published, { status: 'writing', recipeId: null }];
const LANGUAGES: readonly OfferFacts['language'][] = ['en', 'uncertain', 'unsupported'];

const COMBINATIONS = product({
    ...SIGNAL_VALUES,
    site: ['plain.example', 'paid.example'],
    switchOpen: [true, false],
    hasSlot: [true, false],
    holder: HOLDERS,
    hasSteps: [true, false],
    language: LANGUAGES,
});

/** The offer of one combination. */
function offerOfCombination(row: (typeof COMBINATIONS)[number]): PublicVersionOffer {
    const { payment, publisherOptOut, aiOptOut, paidSignature, site, ...over } = row;

    return offerFor({ payment, publisherOptOut, aiOptOut, paidSignature, site, publishedOn: RECENT }, over);
}

describe('offerOf over every combination', () => {
    it('never answers privateOnly when no slot is free', () => {
        const wrong = COMBINATIONS.filter((row) => !row.hasSlot).filter(
            (row) => offerOfCombination(row).kind === 'privateOnly',
        );

        expect(wrong).toEqual([]);
    });

    it('answers only switchOff or its no-slot form with the switch off', () => {
        const answers = new Set(
            COMBINATIONS.filter((row) => !row.switchOpen).map((row) => JSON.stringify(offerOfCombination(row))),
        );

        expect(answers).toEqual(
            new Set([
                JSON.stringify({ kind: 'privateOnly', reason: 'switchOff' }),
                JSON.stringify({ kind: 'deadEnd', reason: 'noWrite' }),
            ]),
        );
    });

    it('gives a hold date only with paidRecent', () => {
        const dated = COMBINATIONS.map(offerOfCombination).filter((offer) => 'holdEndsOn' in offer);

        expect(dated.length).toBeGreaterThan(0);
        expect(dated.every((offer) => offer.kind === 'privateOnly' && offer.reason === 'paidRecent')).toBe(true);
    });

    it.each(SIGNALS)('changes only the credit when %s goes from not stated to not read', (signal) => {
        const met = new Set<string>();

        for (const row of COMBINATIONS.filter((candidate) => candidate[signal] === null)) {
            const stated = offerOfCombination(row);
            const unread = offerOfCombination({ ...row, [signal]: undefined });
            const withoutCredit = (offer: PublicVersionOffer) => ({ ...offer, credit: undefined });

            expect(withoutCredit(unread)).toStrictEqual(withoutCredit(stated));

            if (unread.kind === 'choice' || unread.kind === 'publicOnly') {
                met.add(unread.kind);
                expect(unread.credit).toBe('paid');
            }
        }

        expect(met).toEqual(new Set(['choice', 'publicOnly']));
    });
});

describe('publishGate', () => {
    it.each<[string, PublicVersionOffer, 'choice' | 'publicOnly', 'free' | 'paid', boolean]>([
        ['the same choice', { kind: 'choice', credit: 'free' }, 'choice', 'free', true],
        ['the slots ran out since', { kind: 'publicOnly', credit: 'free' }, 'choice', 'free', true],
        ['a slot opened since', { kind: 'choice', credit: 'paid' }, 'publicOnly', 'paid', true],
        ['the credit changed', { kind: 'choice', credit: 'paid' }, 'choice', 'free', false],
        ['now private only', { kind: 'privateOnly', reason: 'budget' }, 'choice', 'free', false],
        ['now taken', { kind: 'publicExists', status: 'writing', recipeId: null }, 'choice', 'free', false],
        ['now a dead end', { kind: 'deadEnd', reason: 'paid' }, 'publicOnly', 'paid', false],
    ])('%s', (_name, offer, kind, credit, allowed) => {
        expect(publishGate(offer, { kind, credit })).toBe(allowed);
    });
});
