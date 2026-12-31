/**
 * An installed app reads with the GENERATED copy of the contract. A later server's word on the import item view or the
 * job read must not fail the whole answer.
 */
import { describe, expect, it } from 'vitest';
import { importItemSummarySchema, publicVersionJobResponseSchema } from '@kitchensink/schema-recipe';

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

    it('takes an item with no public-version field', () => {
        expect(item({})).toStrictEqual(ITEM);
    });
});

describe('the job read of an older app', () => {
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
