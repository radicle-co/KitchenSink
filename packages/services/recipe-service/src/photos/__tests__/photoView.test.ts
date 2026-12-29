/**
 * The pure photo view: which stored file a photo row shows.
 *
 * A reader is shown a copy or nothing. The gallery takes the large copy, else the small one. The cover takes the
 * small copy of the first photo that has one. `coverPhotoSql.ts` is the same rule in SQL.
 */
import { describe, it, expect } from 'vitest';

import { resolveCoverUrl, resolvePhotoViews } from '../photoView.js';
import { makeRecipePhotoRow } from '../../__fixtures__/index.js';

const CDN = 'https://cdn.example.com';
const S3_KEY = 'recipes/01JOWNER0000000000000000A/00000000-0000-4000-8000-00000000a001/photos/photo-1';
const SMALL_KEY = `${S3_KEY}.thumb.jpg`;
const LARGE_KEY = `${S3_KEY}.large.jpg`;

/** A row with both copies, as every upload saves it. */
function copied(id: string, key: string = S3_KEY) {
    return makeRecipePhotoRow({ id, s3Key: key, thumbnailKey: `${key}.thumb.jpg`, largeKey: `${key}.large.jpg` });
}

/** A row that has no copy. */
function bare(id: string) {
    return makeRecipePhotoRow({ id, s3Key: `${S3_KEY}-${id}`, thumbnailKey: null, largeKey: null });
}

describe('resolvePhotoViews', () => {
    it('shows the large copy, names it, and serves a JPEG', () => {
        const row = makeRecipePhotoRow({
            s3Key: S3_KEY,
            thumbnailKey: SMALL_KEY,
            largeKey: LARGE_KEY,
            contentType: 'image/png',
        });

        expect(resolvePhotoViews([row], CDN)).toStrictEqual([
            {
                id: row.id,
                recipeId: row.recipeId,
                key: LARGE_KEY,
                url: `${CDN}/${LARGE_KEY}`,
                contentType: 'image/jpeg',
                order: 1,
                createdAt: row.createdAt.toISOString(),
            },
        ]);
    });

    it('shows the small copy of a row that has no large one', () => {
        const row = makeRecipePhotoRow({ s3Key: S3_KEY, thumbnailKey: SMALL_KEY, largeKey: null });

        expect(resolvePhotoViews([row], CDN).map((photo) => [photo.key, photo.url])).toStrictEqual([
            [SMALL_KEY, `${CDN}/${SMALL_KEY}`],
        ]);
    });

    it('numbers the photos it shows from 1, whatever places the hidden ones hold', () => {
        const rows = [bare('a'), copied('b'), copied('c')].map((row, sortOrder) => ({ ...row, sortOrder }));

        expect(resolvePhotoViews(rows, CDN).map((photo) => photo.order)).toStrictEqual([1, 2]);
    });

    it('leaves out a row with no copy and keeps the order of the others', () => {
        const rows = [copied('a'), bare('b'), copied('c')];

        expect(resolvePhotoViews(rows, CDN).map((photo) => photo.id)).toStrictEqual(['a', 'c']);
    });
});

describe('resolveCoverUrl', () => {
    it('serves the small copy of the first photo', () => {
        expect(resolveCoverUrl([copied('a'), copied('b', `${S3_KEY}-b`)], CDN)).toBe(`${CDN}/${SMALL_KEY}`);
    });

    it('takes the first photo that has a copy, not the first photo', () => {
        expect(resolveCoverUrl([bare('a'), copied('b')], CDN)).toBe(`${CDN}/${SMALL_KEY}`);
    });

    it('takes a first photo that has only the small copy', () => {
        const smallOnly = makeRecipePhotoRow({ id: 'a', thumbnailKey: 'a.thumb.jpg', largeKey: null });

        expect(resolveCoverUrl([smallOnly, copied('b')], CDN)).toBe(`${CDN}/a.thumb.jpg`);
    });

    it('answers nothing when no photo has a copy', () => {
        expect(resolveCoverUrl([bare('a')], CDN)).toBeUndefined();
        expect(resolveCoverUrl([], CDN)).toBeUndefined();
    });
});
