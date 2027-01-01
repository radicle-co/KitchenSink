import { describe, expect, it } from 'vitest';

import { listCovers } from '../../domain/sourceLists.js';
import type { SourceLists } from '../../domain/sourceClassification.js';
import { makeOfferFacts } from '../__fixtures__/makeOfferFacts.js';
import { offerOf, standingOf } from '../offer.js';
import { asksForAnOffer, sourceFactsOf, titleNamesPublisher, type StoredEvidence } from '../offerFacts.js';

const DIGEST = 'a'.repeat(64);
const LISTS: SourceLists = { paidSite: new Set(), federalPublisher: new Set(), honouredLicence: new Set() };
const CLOCK = { now: () => Date.UTC(2026, 11, 31) };

describe('asksForAnOffer', () => {
    it.each<[string, Parameters<typeof asksForAnOffer>[0], boolean]>([
        ['a paste with no statement yet', { channel: 'paste', statementKind: null, stage: 'received' }, true],
        ['a paste from another person', { channel: 'paste', statementKind: 'fromPerson', stage: 'matched' }, true],
        ['a paste being read', { channel: 'paste', statementKind: 'source', stage: 'parsing' }, true],
        ['a saved paste', { channel: 'paste', statementKind: 'source', stage: 'saved' }, false],
        ['a paste the cook wrote', { channel: 'paste', statementKind: 'authored', stage: 'matched' }, false],
        ['a file item', { channel: 'bulk', statementKind: null, stage: 'matched' }, false],
    ])('%s', (_name, item, asked) => {
        expect(asksForAnOffer(item)).toBe(asked);
    });
});

describe('titleNamesPublisher', () => {
    it.each<[string, string, string, boolean | null]>([
        ['a possessive', "Delish's Lasagne", 'Delish', true],
        ['a name inside', 'The Delish Lasagne', 'Delish', true],
        ['part of a longer word', 'Delishious Lasagne', 'Delish', false],
        ['another case', 'DELISH lasagne', 'delish', true],
        ['another accent form', 'Cafe\u0301 Lasagne', 'Caf\u00e9', true],
        ['both words', 'Bon Appetit Lasagne', 'Bon Appetit', true],
        ['one word of two', 'Bon Lasagne', 'Bon Appetit', false],
        ['a leading the, in the title', 'The Kitchn Soup', 'The Kitchn', true],
        ['a leading the, not in the title', 'Kitchn Soup', 'The Kitchn', true],
        ['a the inside is kept', 'Soup of Kitchn', 'Of The Kitchn', false],
        ['the alone is no name', 'The Soup', 'The', null],
        ['signs alone are no name', 'Soup', '!!!', null],
    ])('%s', (_name, title, publisher, expected) => {
        expect(titleNamesPublisher(title, publisher)).toBe(expected);
    });
});

const evidence = (page?: StoredEvidence['page']): StoredEvidence => ({
    pasteDigest: DIGEST,
    ...(page === undefined ? {} : { page }),
});

describe('sourceFactsOf', () => {
    it('leaves every signal unread when no page was read', () => {
        for (const held of [null, evidence()]) {
            const facts = sourceFactsOf(held, 'Soup');

            expect(facts).toStrictEqual({ address: undefined, source: {} });
        }
    });

    it('reads the page, the site of its address and no signature without a publisher', () => {
        const facts = sourceFactsOf(
            evidence({ address: 'https://www.example.com/soup?utm_source=x', payment: null, publisherOptOut: null }),
            'Soup',
        );

        expect(facts).toStrictEqual({
            address: 'https://www.example.com/soup?utm_source=x',
            source: {
                site: 'example.com',
                payment: null,
                publisherOptOut: null,
                aiOptOut: undefined,
                licence: undefined,
                publishedOn: undefined,
                paidSignature: null,
            },
        });
    });

    it('carries every fact that the page states', () => {
        const facts = sourceFactsOf(
            evidence({
                address: 'https://example.com/soup',
                payment: 'paid',
                publisherOptOut: true,
                aiOptOut: null,
                licence: 'CC BY 4.0',
                publishedOn: '2020-01-01',
                credit: { publisher: 'Delish' },
            }),
            'Delish Lasagne',
        );

        expect(facts).toStrictEqual({
            address: 'https://example.com/soup',
            source: {
                site: 'example.com',
                payment: 'paid',
                publisherOptOut: true,
                aiOptOut: null,
                licence: 'CC BY 4.0',
                publishedOn: '2020-01-01',
                paidSignature: true,
            },
        });
    });

    it.each<[string, 'free' | 'paid', string]>([
        ['a paid page that names its publisher in the title is a signature', 'paid', 'privateOnly'],
        ['a free page that does is a choice', 'free', 'choice'],
    ])('%s', (_name, payment, kind) => {
        const { source } = sourceFactsOf(
            evidence({
                payment,
                publisherOptOut: null,
                aiOptOut: null,
                publishedOn: '2020-01-01',
                credit: { publisher: 'Delish' },
            }),
            'Delish Lasagne',
        );
        const { credit, eligibility } = standingOf(source, LISTS, listCovers, CLOCK);
        const offer = offerOf(makeOfferFacts({ credit, eligibility }));

        expect(offer.kind).toBe(kind);
        expect(offer).toMatchObject(kind === 'privateOnly' ? { reason: 'paidSignature' } : { credit: 'free' });
    });
});
