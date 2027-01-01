import { describe, expect, it } from 'vitest';

import { buildPublicRecipePath, parsePublicRecipePath } from '../publicRecipePath.js';

const ID = '0f0f0f0f-0000-4000-8000-00000000000b';

describe('the public recipe path', () => {
    it.each(['tomato-soup', 'crème brûlée/50%', undefined])('parses what it builds, with the slug %s', (slug) => {
        const path = buildPublicRecipePath({ locale: 'en-GB', id: ID, slug });

        expect(parsePublicRecipePath(path)).toEqual({ locale: 'en-GB', id: ID, slug });
    });

    it('builds the address of the contract', () => {
        expect(buildPublicRecipePath({ locale: 'en-US', id: ID, slug: 'soup' })).toBe(`/en-US/recipe/${ID}/soup`);
        expect(buildPublicRecipePath({ locale: 'en-US', id: ID })).toBe(`/en-US/recipe/${ID}`);
    });

    it('parses a wrong slug to the same id', () => {
        expect(parsePublicRecipePath(`/en-US/recipe/${ID}/anything`)?.id).toBe(ID);
    });

    it('keeps a slug that does not decode as it stands', () => {
        expect(parsePublicRecipePath(`/en-US/recipe/${ID}/100%`)?.slug).toBe('100%');
    });

    it.each(['', '.', '..'])('leaves out the slug "%s", which a browser would take as a folder', (slug) => {
        expect(buildPublicRecipePath({ locale: 'en-US', id: ID, slug })).toBe(`/en-US/recipe/${ID}`);
    });

    it.each(['.', '%2E%2E'])('gives no slug for "%s"', (segment) => {
        expect(parsePublicRecipePath(`/en-US/recipe/${ID}/${segment}`)).toEqual({
            locale: 'en-US',
            id: ID,
            slug: undefined,
        });
    });

    it('builds an address for half an emoji', () => {
        expect(buildPublicRecipePath({ locale: 'en-US', id: ID, slug: 'a\uD83C' })).toBe(
            `/en-US/recipe/${ID}/a%EF%BF%BD`,
        );
    });

    it.each([
        ['a host in front', `evil.com/en-US/recipe/${ID}/soup`],
        ['a first segment that is no route locale', `/fr/recipe/${ID}`],
        ['a malformed id', '/en-US/recipe/soup'],
        ['the in-app address', `/en-US/recipes/${ID}`],
        ['a longer path', `/en-US/recipe/${ID}/soup/more`],
        ['a path with no id', '/en-US/recipe'],
        ['a path with no leading slash', `en-US/recipe/${ID}`],
    ])('does not parse %s', (_case, path) => {
        expect(parsePublicRecipePath(path)).toBeUndefined();
    });
});
