import { describe, expect, it } from 'vitest';

import {
    classifySource,
    type ListCovers,
    type SourceClassification,
    type SourceFacts,
    type SourceLists,
} from '../sourceClassification.js';

const LISTS: SourceLists = {
    paidSite: new Set(['paid.example']),
    federalPublisher: new Set(['agency.example']),
    honouredLicence: new Set([
        'https://creativecommons.org/licenses/by/4.0/',
        'https://creativecommons.org/licenses/by-nc/4.0/',
        'https://creativecommons.org/licenses/by-nd/4.0/',
    ]),
};

/** A host is covered by itself and by a listed parent, so a test can tell the matcher from a plain set lookup. */
const covers: ListCovers = (sites, site) => [...sites].some((listed) => site === listed || site.endsWith(`.${listed}`));

/** A third-party page that was read, on which nothing is stated. */
const NOTHING_STATED: Required<SourceFacts> = {
    ownSiteClaim: null,
    licence: null,
    curatorPublicDomain: null,
    site: 'plain.example',
    payment: null,
    publisherOptOut: null,
    aiOptOut: null,
    paidSignature: null,
    publishedOn: null,
    firstImportedOn: null,
};

const OPEN: SourceClassification = { classification: 'open', credit: 'free', sourceClass: 'site' };
const THIRD_PARTY: SourceClassification = { classification: 'thirdParty', credit: 'free', sourceClass: 'site' };
/** Third-party, and the public version names no site. */
const NAMELESS: SourceClassification = { classification: 'thirdParty', credit: 'paid', sourceClass: 'site' };
const PAID: SourceClassification = { classification: 'paid', credit: 'paid', sourceClass: 'site' };
const LISTED: SourceClassification = { classification: 'thirdParty', credit: 'paid', sourceClass: 'paid_site' };

const BY = 'creativecommons.org/licenses/by/4.0';

/** Each row: what is stated on top of {@link NOTHING_STATED}, and the answer. */
const ROWS: readonly (readonly [string, SourceFacts, SourceClassification])[] = [
    ['nothing stated', {}, THIRD_PARTY],
    ["the cook's own claimed site", { ownSiteClaim: true }, OPEN],
    ['a claim that is not live', { ownSiteClaim: false }, THIRD_PARTY],
    ["a curator's public-domain work", { curatorPublicDomain: true }, OPEN],
    ['not a public-domain work', { curatorPublicDomain: false }, THIRD_PARTY],
    ['an honoured licence', { licence: `https://${BY}/` }, OPEN],
    ['an honoured licence with another scheme and no final slash', { licence: `http://${BY}` }, OPEN],
    ['an honoured licence with capitals and spaces around it', { licence: ` HTTPS://${BY.toUpperCase()}/ ` }, OPEN],
    [
        'an honoured licence in the query of another address',
        { licence: `https://plain.example/reuse?not=https://${BY}/` },
        THIRD_PARTY,
    ],
    [
        'CC BY-NC with an honoured licence after its hash',
        { licence: `https://creativecommons.org/licenses/by-nc/4.0/#://${BY}/` },
        THIRD_PARTY,
    ],
    ['a licence that is not on the list', { licence: 'https://plain.example/terms' }, THIRD_PARTY],
    ['CC BY-NC, even from the list', { licence: 'https://creativecommons.org/licenses/by-nc/4.0/' }, THIRD_PARTY],
    ['CC BY-ND, even from the list', { licence: 'https://creativecommons.org/licenses/by-nd/4.0/' }, THIRD_PARTY],
    ['a listed federal publisher', { site: 'agency.example' }, OPEN],
    ['a host under a listed federal publisher', { site: 'food.agency.example' }, OPEN],
    ['a .gov host that is not listed', { site: 'other.gov' }, THIRD_PARTY],
    ['a site that collects recipes, with no open fact', { site: 'aggregator.example' }, THIRD_PARTY],
    ['a page that says it is free', { payment: 'free' }, THIRD_PARTY],
    ['a paid page', { payment: 'paid' }, PAID],
    ['a metered paywall', { payment: 'metered' }, PAID],
    ['a paid page that states an honoured licence', { payment: 'paid', licence: BY }, PAID],
    ["a paid curator's work", { payment: 'metered', curatorPublicDomain: true }, PAID],
    ['a paid federal publisher', { payment: 'paid', site: 'agency.example' }, PAID],
    ["the cook's own claimed site behind a paywall", { payment: 'metered', ownSiteClaim: true }, OPEN],
    [
        "the cook's own claimed site on the paid list",
        { payment: 'paid', ownSiteClaim: true, site: 'paid.example' },
        { ...OPEN, sourceClass: 'paid_site' },
    ],
    ['an honoured licence on the paid list with no paid sign', { site: 'paid.example', licence: BY }, LISTED],
    ['an open source with a stated opt-out', { licence: BY, publisherOptOut: true, aiOptOut: true }, OPEN],
    ['a site on the paid list', { site: 'paid.example' }, LISTED],
    ['a host under a site on the paid list', { site: 'cooking.paid.example' }, LISTED],
    ['a free page on the paid list', { site: 'paid.example', payment: 'free' }, LISTED],
    ['a paid page on the paid list', { site: 'paid.example', payment: 'paid' }, { ...PAID, sourceClass: 'paid_site' }],
    ['a stated opt-out', { publisherOptOut: true }, THIRD_PARTY],
    ['a signature recipe', { paidSignature: true }, THIRD_PARTY],
    ['a date', { publishedOn: '2026-01-01', firstImportedOn: '2026-02-01' }, THIRD_PARTY],
];

/** The facts that can open a source, each with the value that does. */
const OPENERS: readonly (readonly [keyof SourceFacts, SourceFacts])[] = [
    ['ownSiteClaim', { ownSiteClaim: true }],
    ['licence', { licence: BY }],
    ['curatorPublicDomain', { curatorPublicDomain: true }],
    ['site', { site: 'agency.example' }],
];

/** The signals whose absence from the reading leaves the site unnamed (FR-012b). */
const SIGNALS: readonly (keyof SourceFacts)[] = ['payment', 'publisherOptOut', 'aiOptOut', 'paidSignature'];

const without = (facts: SourceFacts, key: keyof SourceFacts): SourceFacts =>
    Object.fromEntries(Object.entries(facts).filter(([name]) => name !== key));

const classify = (facts: SourceFacts): SourceClassification => classifySource(facts, LISTS, covers);

describe('classifySource', () => {
    it.each(ROWS)('%s', (_name, stated, expected) => {
        expect(classify({ ...NOTHING_STATED, ...stated })).toEqual(expected);
    });

    it.each(OPENERS)('%s opens only when it states so', (name, opening) => {
        const open = { ...NOTHING_STATED, ...opening };

        expect(classify(open).classification).toBe('open');
        expect(classify({ ...NOTHING_STATED, [name]: null }).classification).toBe('thirdParty');
        expect(classify(without(open, name)).classification).toBe('thirdParty');
    });

    it.each(SIGNALS)('names no third-party site when %s was not read', (signal) => {
        expect(classify(without(NOTHING_STATED, signal))).toEqual(NAMELESS);
    });

    it('keeps the credit of an open source when nothing else was read', () => {
        expect(classify({ licence: BY })).toEqual(OPEN);
    });

    it('reads a source with no fact at all as third-party and names no site', () => {
        expect(classify({})).toEqual(NAMELESS);
    });

    it('has a row for every fact', () => {
        const facts = Object.keys(NOTHING_STATED);
        const stated = new Set(ROWS.flatMap(([, row]) => Object.keys(row)));

        expect(facts.length).toBeGreaterThan(0);
        expect(facts.filter((fact) => !stated.has(fact))).toEqual([]);
    });
});
