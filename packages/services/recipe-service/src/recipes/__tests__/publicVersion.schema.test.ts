/**
 * Tests for `publicVersion.schema.ts`, the public-version wire contract (003B), written before the schema. Each row kills
 * one way the shapes could be wrong: an offer that states a date it cannot have, a ready job without what the reading
 * page shows, a publish without the shown version, and an installed app that fails on a later word.
 */
import { describe, expect, it } from 'vitest';
import { PARSE_JOB_LINE_MAX_CHARS } from '@kitchensink/recipe-core/parsing/parse-job-text';

import {
    correctImportLineRequestSchema,
    laterPublicVersionOfferSchema,
    publicVersionJobResponseSchema,
    publicVersionOfferResponseSchema,
    publicVersionSourceViewSchema,
    publicVersionOfferSchema,
    publicVersionOfferViewSchema,
    publicVersionRefusalSchema,
    publishPublicVersionRequestSchema,
    shownPublicVersionOfferSchema,
    startLaterPublicVersionRequestSchema,
    startPublicVersionRequestSchema,
} from '../publicVersion.schema.js';

const RECIPE_ID = '00000000-0000-4000-8000-00000000cc01';

const OFFERS = [
    { kind: 'choice', credit: 'free' },
    { kind: 'privateOnly', reason: 'budget' },
    { kind: 'privateOnly', reason: 'paidRecent', holdEndsOn: '2027-05-01' },
    { kind: 'publicExists', status: 'inReview', recipeId: null },
    { kind: 'publicOnly', credit: 'paid' },
    { kind: 'deadEnd', reason: 'noWrite' },
];

const LINE = { quantity: { kind: 'exact', value: 2 }, unit: 'cup', name: 'Onion' };

const READY = {
    state: 'ready',
    attempts: 1,
    output: {
        title: 'Soup',
        steps: [{ text: 'Cook.' }],
        ingredients: [LINE, { quantity: { kind: 'exact', value: 1 } }],
        servings: 4,
        prepTimeMinutes: null,
        cookTimeMinutes: 20,
        totalTimeMinutes: null,
    },
    leftOut: [{ place: 0, text: 'For the sauce' }],
    shownVersion: 'v1',
};

const ready = (extra: object) => publicVersionJobResponseSchema.safeParse({ ...READY, ...extra }).success;

const PUBLISH = {
    title: 'Soup',
    steps: [{ text: 'Cook.' }],
    shownOffer: { kind: 'choice', credit: 'free' },
    shownVersion: 'v1',
};

describe('publicVersionOfferSchema', () => {
    it.each(OFFERS)('takes $kind', (offer) => {
        expect(publicVersionOfferSchema.parse(offer)).toStrictEqual(offer);
    });

    it('refuses holdEndsOn on any reason but paidRecent', () => {
        const offer = { kind: 'privateOnly', reason: 'budget', holdEndsOn: '2027-05-01' };

        expect(publicVersionOfferSchema.safeParse(offer).success).toBe(false);
    });

    it('is closed: an unknown kind or reason is refused', () => {
        expect(publicVersionOfferSchema.safeParse({ kind: 'later' }).success).toBe(false);
        expect(publicVersionOfferSchema.safeParse({ kind: 'privateOnly', reason: 'under16' }).success).toBe(false);
    });

    it('gives the later route no publicOnly and no deadEnd', () => {
        expect(laterPublicVersionOfferSchema.safeParse({ kind: 'publicOnly', credit: 'free' }).success).toBe(false);
        expect(laterPublicVersionOfferSchema.safeParse({ kind: 'deadEnd', reason: 'paid' }).success).toBe(false);
    });

    it.each([
        { kind: 'later' },
        { kind: 'privateOnly', reason: 'under16' },
        { kind: 'deadEnd', reason: 'closed' },
        { kind: 'deadEnd', reason: 'budget' },
        { kind: 'privateOnly', reason: 'noWrite' },
        { kind: 'choice', credit: 'shared' },
        { kind: 'publicExists', status: 'retracted', recipeId: null },
    ])('reads as absent in a view when a word is new: %o', (offer) => {
        expect(publicVersionOfferViewSchema.parse(offer)).toBeUndefined();
    });

    it('still fails a broken known offer in a view', () => {
        const offer = { kind: 'privateOnly', reason: 'budget', holdEndsOn: '2027-05-01' };

        expect(publicVersionOfferViewSchema.safeParse(offer).success).toBe(false);
        expect(publicVersionOfferViewSchema.safeParse({ kind: 'choice' }).success).toBe(false);
    });
});

describe('publicVersionJobResponseSchema', () => {
    it('takes a ready job: a line without a name stays, with its amount', () => {
        expect(publicVersionJobResponseSchema.parse(READY)).toStrictEqual(READY);
    });

    it('takes a ready job with an empty title', () => {
        expect(ready({ output: { ...READY.output, title: '' } })).toBe(true);
    });

    it.each(['output', 'leftOut', 'shownVersion'])('refuses a ready job without %s', (key) => {
        expect(ready({ [key]: undefined })).toBe(false);
    });

    it('refuses a ready job whose output has no ingredient lines', () => {
        expect(ready({ output: { ...READY.output, ingredients: undefined } })).toBe(false);
    });

    it('takes a ready job with no copy of the cook, and one with a line that is null', () => {
        expect(ready({ yourCopy: undefined })).toBe(true);
        expect(ready({ yourCopy: { steps: [], lines: [{ place: 0, text: 'two onions' }, null] } })).toBe(true);
    });

    it('keeps two equal lines of the cook at their two places', () => {
        const lines = [
            { place: 1, text: '1 egg' },
            { place: 2, text: '1 egg' },
        ];
        const job = publicVersionJobResponseSchema.parse({ ...READY, yourCopy: { steps: [], lines } });

        expect(job).toMatchObject({ yourCopy: { lines } });
    });

    it('refuses a copy whose lines do not match the public lines in number', () => {
        expect(ready({ yourCopy: { steps: [], lines: [null] } })).toBe(false);
    });

    it('gives a public line no group label', () => {
        const output = { ...READY.output, ingredients: [{ ...LINE, groupLabel: 'For the sauce' }, LINE] };
        const job = publicVersionJobResponseSchema.parse({ ...READY, output });

        expect(JSON.stringify(job)).not.toContain('groupLabel');
    });

    it.each(['pending', 'writing', 'checkRefused', 'budgetSpent', 'failed', 'cancelled', 'published'])(
        'holds no text in %s',
        (state) => {
            expect(publicVersionJobResponseSchema.safeParse({ state, attempts: 0 }).success).toBe(true);

            const carried = [
                { output: READY.output },
                { leftOut: [] },
                { shownVersion: 'v1' },
                { yourCopy: { steps: [], lines: [] } },
            ];

            for (const extra of carried) {
                expect(publicVersionJobResponseSchema.safeParse({ state, attempts: 0, ...extra }).success).toBe(false);
            }
        },
    );

    it('reads an unknown state with the fields of ready as unrecognised', () => {
        const job = publicVersionJobResponseSchema.parse({ ...READY, state: 'reviewing' });

        expect(job).toStrictEqual({ state: 'unrecognised', attempts: 1 });
    });

    it('reads a new refusal as absent and keeps the job', () => {
        const job = publicVersionJobResponseSchema.parse({ state: 'checkRefused', attempts: 1, refusal: 'tooShort' });

        expect(job).toEqual({ state: 'checkRefused', attempts: 1 });
    });
});

describe('the requests', () => {
    it('takes the shown offer only as choice or publicOnly, and no extra key', () => {
        const extra = { kind: 'choice', credit: 'free', extra: 1 };

        expect(shownPublicVersionOfferSchema.safeParse({ kind: 'choice', credit: 'free' }).success).toBe(true);
        expect(shownPublicVersionOfferSchema.safeParse({ kind: 'deadEnd', credit: 'free' }).success).toBe(false);
        expect(shownPublicVersionOfferSchema.safeParse(extra).success).toBe(false);
    });

    it('refuses a publish without the shown version', () => {
        const without = { ...PUBLISH, shownVersion: undefined };

        expect(publishPublicVersionRequestSchema.safeParse(PUBLISH).success).toBe(true);
        expect(publishPublicVersionRequestSchema.safeParse(without).success).toBe(false);
    });

    it.each([
        { leaveOut: [0, 2], taken: true },
        { leaveOut: [1, 1], taken: false },
        { leaveOut: [-1], taken: false },
        { leaveOut: [0.5], taken: false },
    ])('takes leaveOut $leaveOut: $taken', ({ leaveOut, taken }) => {
        const shownOffer = { kind: 'choice', credit: 'free' };

        expect(startPublicVersionRequestSchema.safeParse({ choice: 'both', shownOffer, leaveOut }).success).toBe(taken);
        expect(startLaterPublicVersionRequestSchema.safeParse({ shownOffer, leaveOut }).success).toBe(taken);
    });

    it('takes no publicOnly on the later route', () => {
        const shownOffer = { kind: 'publicOnly', credit: 'free' };

        expect(startLaterPublicVersionRequestSchema.safeParse({ shownOffer }).success).toBe(false);
    });

    it.each([
        { text: '', taken: false },
        { text: '   ', taken: false },
        { text: '20 g butter\nsalt', taken: false },
        { text: '20 g butter\r\nsalt', taken: false },
        { text: '20 g butter\u2028salt', taken: true },
        { text: 'x'.repeat(PARSE_JOB_LINE_MAX_CHARS + 1), taken: false },
        { text: 'x'.repeat(PARSE_JOB_LINE_MAX_CHARS), taken: true },
        { text: '20 g butter', taken: true },
    ])('takes a corrected line $text: $taken', ({ text, taken }) => {
        expect(correctImportLineRequestSchema.safeParse({ text }).success).toBe(taken);
    });
});

describe('publicVersionRefusalSchema', () => {
    const refusal = (code: string, details?: object) =>
        publicVersionRefusalSchema.safeParse({ code, message: 'no', details });

    it.each([
        { code: 'ITEM_SAVED', details: { recipeId: RECIPE_ID } },
        { code: 'ATTEMPTS_USED' },
        { code: 'PUBLIC_VERSION_EXISTS', details: { recipeId: null } },
        { code: 'OFFER_CHANGED', details: { offer: OFFERS[0] } },
        { code: 'ITEM_NOT_READY' },
        { code: 'ITEM_NOT_PASTE' },
        { code: 'IMPORT_AUTHORED_HAS_NO_CHOICE' },
        {
            code: 'FACT_FLAGS',
            details: {
                flags: [
                    { kind: 'step', line: 'Bake.' },
                    { kind: 'allergen', ingredient: 'peanut' },
                    { kind: 'factAdded', line: 'Rest it.' },
                ],
            },
        },
        { code: 'TOO_SIMILAR' },
        { code: 'CHECK_UNAVAILABLE' },
        { code: 'PRIVATE_COPY_CHANGED' },
        { code: 'LINES_CHANGED' },
        { code: 'LINES_UNREAD', details: { lines: [{ place: 0, text: 'For the sauce' }] } },
        { code: 'AGE_CONFIRM_NEEDED' },
        { code: 'NOT_RETRYABLE' },
        { code: 'NOT_KEEPABLE' },
        { code: 'UNSAFE_CHARACTERS', details: { reason: 'direction', word: '', field: { kind: 'step', index: 0 } } },
        { code: 'UNSAFE_CHARACTERS', details: { reason: 'lookAlike', word: 'a', field: { kind: 'title' } } },
        { code: 'UNSAFE_CHARACTERS', details: { reason: 'mixedScripts', word: 'a', field: { kind: 'title' } } },
    ])('takes $code', ({ code, details }) => {
        const answer = details === undefined ? { code, message: 'no' } : { code, message: 'no', details };

        expect(publicVersionRefusalSchema.parse(answer)).toStrictEqual(answer);
    });

    it('refuses a step index of -1', () => {
        const details = { reason: 'direction', word: '', field: { kind: 'step', index: -1 } };

        expect(refusal('UNSAFE_CHARACTERS', details).success).toBe(false);
    });

    it('refuses a code without the extra values that it must carry', () => {
        expect(refusal('ITEM_SAVED').success).toBe(false);
        expect(refusal('LINES_UNREAD').success).toBe(false);
    });

    it('keeps the flags when a flag kind is new', () => {
        const parsed = refusal('FACT_FLAGS', { flags: [{ kind: 'timing', line: 'Bake.' }] });

        expect(parsed.data).toEqual({ code: 'FACT_FLAGS', message: 'no', details: { flags: [{ line: 'Bake.' }] } });
    });

    it('keeps the word when the reason or the field is new', () => {
        const parsed = refusal('UNSAFE_CHARACTERS', { reason: 'emoji', word: 'a', field: { kind: 'note' } });

        expect(parsed.data).toEqual({
            code: 'UNSAFE_CHARACTERS',
            message: 'no',
            details: { word: 'a' },
        });
    });
});

describe('an answer from a server with a later limit or word', () => {
    it('takes a place past the pasted-line limit of today', () => {
        const job = { ...READY, leftOut: [{ place: 200, text: 'For the sauce' }] };

        expect(publicVersionJobResponseSchema.safeParse(job).success).toBe(true);
    });

    it.each([{ kind: 'privateOnly', reason: 'under16' }, { kind: 'later' }])(
        'reads the offer route answer as no offer when a word is new: %o',
        (offer) => {
            expect(publicVersionOfferResponseSchema.parse({ offer }).offer).toBeUndefined();
        },
    );

    it('still fails a broken known offer of the offer route', () => {
        const offer = { kind: 'publicOnly', credit: 'free' };

        expect(publicVersionOfferResponseSchema.safeParse({ offer }).success).toBe(false);
    });
});

describe('a broken value is refused, never read as absent', () => {
    it.each([
        ['an offer of null', publicVersionOfferResponseSchema, { offer: null }],
        ['an offer that is a word', publicVersionOfferResponseSchema, { offer: 'choice' }],
        ['an offer kind that is a number', publicVersionOfferResponseSchema, { offer: { kind: 42 } }],
        ['a source of null', publicVersionSourceViewSchema, null],
        ['a job answer of null', publicVersionJobResponseSchema, null],
        ['a job answer that is a word', publicVersionJobResponseSchema, 'ready'],
    ])('refuses %s', (_name, schema, value) => {
        expect(schema.safeParse(value).success).toBe(false);
    });
});

describe('what the requests refuse', () => {
    const shownOffer = { kind: 'choice', credit: 'free' };
    const START = { choice: 'public', shownOffer };

    it.each([
        { what: 'a blank title', request: { ...PUBLISH, title: '  ' } },
        { what: 'no steps', request: { ...PUBLISH, steps: [] } },
        { what: 'a blank step', request: { ...PUBLISH, steps: [{ text: ' ' }] } },
        { what: 'an empty shown version', request: { ...PUBLISH, shownVersion: '' } },
        { what: 'a shown version of 256', request: { ...PUBLISH, shownVersion: 'v'.repeat(256) } },
        { what: 'an extra key', request: { ...PUBLISH, extra: 1 } },
    ])('refuses a publish with $what', ({ request }) => {
        expect(publishPublicVersionRequestSchema.safeParse(request).success).toBe(false);
    });

    it('refuses an extra key on both starts and on the correction', () => {
        expect(startPublicVersionRequestSchema.safeParse({ ...START, extra: 1 }).success).toBe(false);
        expect(startLaterPublicVersionRequestSchema.safeParse({ shownOffer, extra: 1 }).success).toBe(false);
        expect(correctImportLineRequestSchema.safeParse({ text: 'salt', extra: 1 }).success).toBe(false);
    });

    it('refuses the choice private and a place of 200', () => {
        expect(startPublicVersionRequestSchema.safeParse(START).success).toBe(true);
        expect(startPublicVersionRequestSchema.safeParse({ ...START, choice: 'private' }).success).toBe(false);
        expect(startPublicVersionRequestSchema.safeParse({ ...START, leaveOut: [200] }).success).toBe(false);
    });
});

describe('every word that an answer may carry', () => {
    const privateReasons = [
        'paidRecent',
        'paidSignature',
        'publisherOptOut',
        'aiOptOut',
        'budget',
        'noSteps',
        'noSourceAddress',
        'languageUnsupported',
        'languageUncertain',
        'switchOff',
    ];
    const offers = [
        ...privateReasons.map((reason) => ({ kind: 'privateOnly', reason })),
        { kind: 'deadEnd', reason: 'paid' },
        { kind: 'deadEnd', reason: 'noWrite' },
        { kind: 'publicExists', status: 'published', recipeId: RECIPE_ID },
        { kind: 'publicExists', status: 'writing', recipeId: null },
        { kind: 'publicExists', status: 'inReview', recipeId: null },
        { kind: 'choice', credit: 'free' },
        { kind: 'publicOnly', credit: 'paid' },
    ];

    it.each(offers)('is kept in the offer: %o', (offer) => {
        expect(publicVersionOfferViewSchema.parse(offer)).toStrictEqual(offer);
    });

    it.each(['factMissing', 'factAdded', 'tooSimilar', 'unreadable'])('keeps the refusal %s of a job', (refusal) => {
        const job = { state: 'checkRefused', attempts: 1, refusal };

        expect(publicVersionJobResponseSchema.parse(job)).toStrictEqual(job);
    });

    it('takes null servings and times', () => {
        const output = {
            ...READY.output,
            servings: null,
            prepTimeMinutes: null,
            cookTimeMinutes: null,
            totalTimeMinutes: null,
        };

        expect(ready({ output })).toBe(true);
    });

    it('takes the choice public at Start', () => {
        const shownOffer = { kind: 'choice', credit: 'free' };

        expect(startPublicVersionRequestSchema.safeParse({ choice: 'public', shownOffer }).success).toBe(true);
    });
});
