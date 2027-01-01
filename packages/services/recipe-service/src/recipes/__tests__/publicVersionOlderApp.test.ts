/**
 * An installed app reads with the GENERATED copy of the contract. A later server's word on the import item view or the
 * job read must not fail the whole answer.
 */
import { describe, expect, it } from 'vitest';
import {
    importItemSummarySchema,
    publicVersionJobResponseSchema,
    publicVersionOfferResponseSchema,
} from '@kitchensink/schema-recipe';

const ITEM = {
    ordinal: 0,
    title: 'Soup',
    stage: 'matched',
    review: 'pending',
    statement: null,
    visibility: null,
    recipeId: null,
    issue: null,
};

const JOB_ID = '00000000-0000-4000-8000-00000000ab01';

const item = (extra: object) => importItemSummarySchema.parse({ ...ITEM, ...extra });

describe('the import item view of an older app', () => {
    it('keeps what it knows', () => {
        const fields = {
            source: { classification: 'open', domain: null },
            offer: { kind: 'choice', credit: 'free' },
            publicVersionJob: { jobId: JOB_ID, state: 'ready' },
            unreadLines: [{ place: 2, text: 'For the sauce' }],
        };

        expect(item(fields)).toStrictEqual({ ...ITEM, ...fields });
    });

    it.each(['bulk', 'paste'])('keeps the channel %s', (channel) => {
        expect(item({ channel }).channel).toBe(channel);
    });

    it('reads an unknown channel as absent', () => {
        expect(item({ channel: 'scan' }).channel).toBeUndefined();
    });

    it('reads an unknown offer as absent', () => {
        expect(item({ offer: { kind: 'sponsored' } }).offer).toBeUndefined();
    });

    it('reads a source with an unknown classification as absent', () => {
        expect(item({ source: { classification: 'licensed', domain: 'example.org' } }).source).toBeUndefined();
    });

    it('reads an unknown job state as unrecognised', () => {
        const job = item({ publicVersionJob: { jobId: JOB_ID, state: 'escalated' } }).publicVersionJob;

        expect(job).toStrictEqual({ jobId: JOB_ID, state: 'unrecognised' });
    });

    it('takes an unread line past the pasted-line limit of today', () => {
        const unreadLines = [{ place: 200, text: 'For the sauce' }];

        expect(item({ unreadLines }).unreadLines).toStrictEqual(unreadLines);
    });

    it('takes a null job', () => {
        expect(item({ publicVersionJob: null }).publicVersionJob).toBeNull();
    });

    it('takes an item with no public-version field', () => {
        expect(item({})).toStrictEqual(ITEM);
    });
});

describe('the offer route of an older app', () => {
    it('reads a later reason as no offer', () => {
        const offer = { kind: 'privateOnly', reason: 'under16' };

        expect(publicVersionOfferResponseSchema.parse({ offer }).offer).toBeUndefined();
    });
});

describe('the job read of an older app', () => {
    it('takes a left-out line past the pasted-line limit of today', () => {
        const job = {
            state: 'ready',
            attempts: 1,
            output: {
                title: '',
                steps: [],
                ingredients: [],
                servings: null,
                prepTimeMinutes: null,
                cookTimeMinutes: null,
                totalTimeMinutes: null,
            },
            leftOut: [{ place: 200, text: 'For the sauce' }],
            shownVersion: 'v1',
        };

        expect(publicVersionJobResponseSchema.parse(job)).toStrictEqual(job);
    });

    it('reads an unknown state with the fields of ready as unrecognised', () => {
        const job = publicVersionJobResponseSchema.parse({
            state: 'reviewing',
            attempts: 1,
            output: {},
            leftOut: [],
            shownVersion: 'v1',
        });

        expect(job).toStrictEqual({ state: 'unrecognised', attempts: 1 });
    });

    it('keeps a refused job whose refusal word is new', () => {
        const job = publicVersionJobResponseSchema.parse({ state: 'checkRefused', attempts: 1, refusal: 'tooShort' });

        expect(job).toEqual({ state: 'checkRefused', attempts: 1 });
    });
});
