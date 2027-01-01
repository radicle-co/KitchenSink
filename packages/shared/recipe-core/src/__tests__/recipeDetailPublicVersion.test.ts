/**
 * The public-version fields of the recipe read. All are optional, and a later word from a newer server must not close the
 * whole recipe on an installed app (the client parses every detail answer with `recipeDetailSchema`).
 */
import { describe, expect, it } from 'vitest';

import { creditCookSchema, publicVersionJobViewSchema, recipeDetailSchema } from '../index.js';

const BASE = {
    id: 'r1',
    ownerId: 'u1',
    title: 'Soup',
    prepTimeMinutes: 1,
    cookTimeMinutes: 1,
    totalTimeMinutes: 2,
    servings: 1,
    visibility: 'private',
    status: 'published',
    sourceType: 'user_created',
    hasSubstantiveEdit: false,
    dietaryFlags: [],
    tags: [],
    currentVersion: 1,
    ratingCount: 0,
    usesPremiumCapability: false,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ingredients: [],
    steps: [],
    photos: [],
    nutrition: { calories: 0, proteinG: 0, carbsG: 0, fatG: 0, isComplete: true, freshness: 'fresh' },
};

const read = (extra: object) => recipeDetailSchema.parse({ ...BASE, ...extra });

const JOB_ID = '00000000-0000-4000-8000-00000000ab01';

describe('recipeDetailSchema, public-version fields', () => {
    it('keeps every field a newer server sends', () => {
        const fields = {
            credit: {
                checker: { displayName: 'Ana', username: null },
                basedOn: { domain: 'example.org', url: 'https://example.org/soup' },
            },
            sourceRecordId: JOB_ID,
            hasSourceRecord: true,
            publicVersionJob: { jobId: JOB_ID, state: 'writing' },
            author: { kind: 'former' },
        };

        expect(read(fields)).toMatchObject(fields);
    });

    it('keeps the nulls: no credit, no record, no job', () => {
        const fields = { credit: null, sourceRecordId: null, publicVersionJob: null };

        expect(read(fields)).toMatchObject(fields);
    });

    it.each([
        { checker: { displayName: 'Ana', username: null }, basedOn: null },
        { checker: null, basedOn: { domain: 'example.org', url: 'https://example.org/soup' } },
    ])('takes a credit with one half null: %o', (credit) => {
        expect(read({ credit }).credit).toStrictEqual(credit);
    });

    it('adds nothing when no field is sent', () => {
        const keys = Object.keys(read({}));

        for (const key of ['credit', 'sourceRecordId', 'hasSourceRecord', 'publicVersionJob', 'author']) {
            expect(keys).not.toContain(key);
        }
    });

    it('reads an unknown job state as unrecognised, and keeps the job', () => {
        const extra = { publicVersionJob: { jobId: JOB_ID, state: 'escalated', output: { title: 'x' } } };

        expect(read(extra).publicVersionJob).toStrictEqual({ jobId: JOB_ID, state: 'unrecognised' });
    });

    it('reads an author of an unknown kind as absent', () => {
        expect(read({ author: { kind: 'team' } }).author).toBeUndefined();
    });

    it('still refuses a broken known author and a broken job', () => {
        expect(() => read({ author: 'former' })).toThrow();
        expect(() => read({ publicVersionJob: { state: 'ready' } })).toThrow();
    });

    it.each([
        ['a job state that is a number', publicVersionJobViewSchema, { jobId: JOB_ID, state: 7 }],
        ['an author of null', recipeDetailSchema.shape.author, null],
        ['an author that is a word', recipeDetailSchema.shape.author, 'former'],
        ['an author kind that is a number', recipeDetailSchema.shape.author, { kind: 5 }],
    ])('refuses %s', (_name, schema, value) => {
        expect(schema.safeParse(value).success).toBe(false);
    });

    it('refuses a credit link that is not a web address', () => {
        const credit = { checker: null, basedOn: { domain: 'a', url: 'javascript:alert(1)' } };

        expect(() => read({ credit })).toThrow();
    });
});

describe('creditCookSchema', () => {
    it('holds at least one name that is not blank', () => {
        expect(creditCookSchema.safeParse({ displayName: null, username: 'ana' }).success).toBe(true);
        expect(creditCookSchema.safeParse({ displayName: null, username: null }).success).toBe(false);
        expect(creditCookSchema.safeParse({ displayName: '  ', username: null }).success).toBe(false);
    });
});
