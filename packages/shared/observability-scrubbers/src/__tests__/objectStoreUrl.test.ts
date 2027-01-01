import { describe, expect, it } from 'vitest';

import { isObjectStoreUrl } from '../objectStoreUrl.js';

describe('isObjectStoreUrl', () => {
    it.each([
        'https://bucket.s3.us-east-1.amazonaws.com/recipes/a/b/photos/c',
        'https://bucket.s3.amazonaws.com/recipes/a/b',
        'https://s3.us-east-1.amazonaws.com/bucket/recipes/a/b',
        'https://bucket.s3.dualstack.us-east-1.amazonaws.com/k',
        'https://s3-us-west-2.amazonaws.com/bucket/k',
    ])('is true for %s', (url) => {
        expect(isObjectStoreUrl(url)).toBe(true);
    });

    it.each([
        'https://d111111abcdef8.cloudfront.net/recipes/a/b',
        'https://cloudfront.amazonaws.com/2020-05-31/distribution/E1/invalidation',
        'https://sqs.us-east-1.amazonaws.com/123456789012/queue',
        'https://api.clerk.com/v1/users',
        'https://food.example.com/api/v1/foods/s3',
        'https://recipe.example.com/api/v1/recipes/00000000-0000-4000-8000-000000000001',
        'https://s3.example.com/k',
        '/recipes/a/b',
    ])('is false for %s', (url) => {
        expect(isObjectStoreUrl(url)).toBe(false);
    });
});
