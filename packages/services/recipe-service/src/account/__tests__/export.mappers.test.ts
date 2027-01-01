/**
 * Unit tests for the pure row→export Data Mappers (`export.mappers.ts`) — the GDPR export's
 * transformation core.
 *
 * Requirement → test map:
 *
 *   - **Art. 20 (§Dates)** — every `timestamptz` is normalized to an ISO-8601 string, from BOTH a `Date`
 *     (pg's default) and an already-ISO string; nullable timestamps preserve `null`.
 *     → `describe('toIsoString / toIsoStringOrNull')`
 *   - **faithful mirror** — nullable columns are carried through as explicit `null`, not dropped; a
 *     tombstoned recipe's `deletedAt` is exported (so the document mirrors what erasure removes).
 *     → `describe('mapRecipe')`
 *   - **owner-scoped grouping** — a collection embeds ONLY its own memberships (filtered by `collectionId`).
 *     → `describe('mapCollection')`
 *   - **metadata, not bytes** — a photo gives its upload's private address and the CDN URL of each copy it has;
 *     a version maps metadata only.
 *     → `describe('mapPhoto')` / `describe('mapVersion')`
 */
import { describe, it, expect } from 'vitest';

import {
    mapAuthorHandle,
    mapCollection,
    mapMembership,
    mapPhoto,
    mapRating,
    mapRecipe,
    mapVersion,
    toIsoString,
    toIsoStringOrNull,
} from '../export.mappers.js';
import {
    makeAuthorHandleRow,
    makeCollectionRow,
    makeMembershipRow,
    makePhotoRow,
    makeRatingRow,
    makeRecipeRow,
    makeVersionRow,
} from '../__fixtures__/export.fixtures.js';

const CDN = 'https://cdn.example.com';

describe('toIsoString / toIsoStringOrNull', () => {
    it('normalizes a Date to an ISO-8601 string', () => {
        expect(toIsoString(new Date('2026-01-15T12:00:00.000Z'))).toBe('2026-01-15T12:00:00.000Z');
    });

    it('normalizes a pg timestamp string to an ISO-8601 string', () => {
        expect(toIsoString('2026-01-15 12:00:00+00')).toBe('2026-01-15T12:00:00.000Z');
    });

    it('preserves null for a nullable timestamp', () => {
        expect(toIsoStringOrNull(null)).toBeNull();
        expect(toIsoStringOrNull(new Date('2026-01-15T12:00:00.000Z'))).toBe('2026-01-15T12:00:00.000Z');
    });
});

describe('mapRecipe reads the origin column (0103)', () => {
    // The deprecated triple says "own"; only a mapper that reads `origin` gives the book.
    it('exports the label and kind the stored origin decodes to', () => {
        const result = mapRecipe(
            makeRecipeRow({ origin: 'book', sourceType: 'user_created', sourceKind: null, statementKind: null }),
        );

        expect(result).toMatchObject({ sourceType: 'imported_physical', sourceKind: 'book' });
    });

    it.each([
        ['commiseWritten', 'commise_written'],
        ['noSuchOrigin', 'noSuchOrigin'],
    ])('never drops a %s recipe: its source type is %s', (origin, sourceType) => {
        // The column is text: the row is built first, so the factory never decodes a word it does not know.
        const row = Object.assign(makeRecipeRow(), { origin });

        expect(mapRecipe(row)).toMatchObject({ sourceType, sourceKind: null });
    });

    it('exports a null kind for an origin that states none', () => {
        expect(mapRecipe(makeRecipeRow({ origin: 'publicDomain' }))).toMatchObject({
            sourceType: 'imported_public',
            sourceKind: null,
        });
    });
});

describe('mapRecipe', () => {
    it('maps every field and renders dates as ISO strings', () => {
        const result = mapRecipe(makeRecipeRow());

        expect(result).toMatchObject({
            id: '00000000-0000-4000-8000-00000000r001',
            title: 'Classic Margherita Pizza',
            dietaryFlags: ['vegetarian'],
            tags: ['dinner'],
            averageRating: '4.50',
            // The byline's username is the caller's data too (plan 2026-10-15-010), so the export carries it.
            authorDisplayName: 'chef-anna',
            authorUsername: 'chef_anna',
            createdAt: '2026-01-15T12:00:00.000Z',
            updatedAt: '2026-02-20T09:30:00.000Z',
        });
    });

    it('carries nullable columns through as explicit null (a full-shape document)', () => {
        const result = mapRecipe(
            makeRecipeRow({
                description: null,
                difficulty: null,
                mealType: null,
                cuisine: null,
                authorDisplayName: null,
            }),
        );

        expect(result.description).toBeNull();
        expect(result.difficulty).toBeNull();
        expect(result.mealType).toBeNull();
        expect(result.cuisine).toBeNull();
        expect(result.authorDisplayName).toBeNull();
    });

    // ⛔ A GDPR export that omits a stored field is a compliance defect, not a cosmetic one: it is data the
    // service holds about the caller. `mealType` (U34) was added to the row, the DAL, the mapper's row TYPE
    // and the fixture — and missed here, which is exactly how a field goes unexported for a year. Every
    // sibling classification axis is asserted alongside it so the omission cannot recur one field at a time.
    it('exports EVERY classification axis a recipe carries, meal type included', () => {
        const result = mapRecipe(makeRecipeRow());

        expect(result.mealType).toBe('dinner');
        expect(result.difficulty).toBe('easy');
        expect(result.cuisine).not.toBeUndefined();
        expect(result.tags).toEqual(['dinner']);
        expect(result.dietaryFlags).toEqual(['vegetarian']);
    });

    it('exports a tombstoned recipe with its deletedAt, so the export mirrors what erasure removes', () => {
        const result = mapRecipe(makeRecipeRow({ deletedAt: new Date('2026-03-01T00:00:00.000Z'), status: 'draft' }));

        expect(result.deletedAt).toBe('2026-03-01T00:00:00.000Z');
        expect(result.status).toBe('draft');
    });

    /** ADR-0058 — the first-publish instant is a stored fact about the cook's recipe, so the export carries it. */
    it('exports when the recipe was first published, and null for a draft never published', () => {
        const published = mapRecipe(makeRecipeRow({ firstPublishedAt: new Date('2026-02-01T08:00:00.000Z') }));
        const neverPublished = mapRecipe(makeRecipeRow({ status: 'draft', firstPublishedAt: null }));

        expect(published.firstPublishedAt).toBe('2026-02-01T08:00:00.000Z');
        expect(neverPublished.firstPublishedAt).toBeNull();
    });

    it('exports a recipe whose cook erased their account key for key as any other (0104)', () => {
        expect(mapRecipe(makeRecipeRow({ authorErased: true }))).toStrictEqual(
            mapRecipe(makeRecipeRow({ authorErased: false })),
        );
    });

    it('exports two recipes that differ only in their media key alike, so the key never leaves', () => {
        const other = makeRecipeRow({ mediaKey: '3c2b1a0f-9e8d-4c7b-a6f5-4e3d2c1b0a9f' });

        expect(mapRecipe(other)).toStrictEqual(mapRecipe(makeRecipeRow()));
    });

    it('leaves an active recipe deletedAt null', () => {
        expect(mapRecipe(makeRecipeRow()).deletedAt).toBeNull();
    });
});

describe('mapMembership', () => {
    it('maps a junction row to { recipeId, addedAt, addedVia }', () => {
        const result = mapMembership(makeMembershipRow({ addedVia: 'clone_seed' }));

        expect(result).toEqual({
            recipeId: '00000000-0000-4000-8000-00000000r001',
            addedAt: '2026-01-15T12:00:00.000Z',
            addedVia: 'clone_seed',
        });
    });
});

describe('mapCollection', () => {
    it('embeds only the memberships whose collectionId matches (owner-scoped grouping)', () => {
        const collection = makeCollectionRow({ id: 'coll-A' });
        const memberships = [
            makeMembershipRow({ collectionId: 'coll-A', recipeId: 'r1' }),
            makeMembershipRow({ collectionId: 'coll-B', recipeId: 'r2' }),
            makeMembershipRow({ collectionId: 'coll-A', recipeId: 'r3' }),
        ];

        const result = mapCollection(collection, memberships);

        expect(result.recipes.map((member) => member.recipeId)).toEqual(['r1', 'r3']);
    });

    it('maps a membership-less collection to an empty recipes array', () => {
        const result = mapCollection(makeCollectionRow({ id: 'coll-A' }), []);

        expect(result.recipes).toEqual([]);
    });

    it('renders lastPulledAt as ISO when present and null when absent', () => {
        expect(mapCollection(makeCollectionRow({ lastPulledAt: null }), []).lastPulledAt).toBeNull();
        expect(
            mapCollection(makeCollectionRow({ lastPulledAt: new Date('2026-04-01T00:00:00.000Z') }), []).lastPulledAt,
        ).toBe('2026-04-01T00:00:00.000Z');
    });
});

describe('mapRating', () => {
    it('maps a rating row with ISO dates', () => {
        const result = mapRating(makeRatingRow({ stars: 3 }));

        expect(result).toMatchObject({ stars: 3, createdAt: '2026-01-15T12:00:00.000Z' });
    });
});

describe('mapPhoto', () => {
    const original = { url: 'https://store.example.com/k/orig.jpg?signed', expiresAt: '2026-01-15T13:00:00.000Z' };

    it('gives the private address of the upload, its end, and the lasting addresses of both copies', () => {
        const row = makePhotoRow({ s3Key: 'k/orig.jpg', thumbnailKey: 'k/thumb.jpg', largeKey: 'k/large.jpg' });

        const result = mapPhoto(row, CDN, original);

        expect(result.key).toBe('k/orig.jpg');
        expect(result.originalUrl).toBe(original.url);
        expect(result.originalUrlExpiresAt).toBe(original.expiresAt);
        expect(result.largeUrl).toBe('https://cdn.example.com/k/large.jpg');
        expect(result.thumbnailKey).toBe('k/thumb.jpg');
        expect(result.thumbnailUrl).toBe('https://cdn.example.com/k/thumb.jpg');
        // No lasting address opens the upload.
        expect(Object.values(result)).not.toContain('https://cdn.example.com/k/orig.jpg');
    });

    it('maps the address of a copy that does not exist to null', () => {
        const result = mapPhoto(makePhotoRow({ thumbnailKey: null, largeKey: null }), CDN, original);

        expect(result.thumbnailKey).toBeNull();
        expect(result.thumbnailUrl).toBeNull();
        expect(result.largeUrl).toBeNull();
    });
});

describe('mapVersion', () => {
    it('maps version metadata only (no snapshot field)', () => {
        const result = mapVersion(makeVersionRow({ versionNumber: 3, baseVersion: 2 }));

        expect(result).toEqual({
            id: '00000000-0000-4000-8000-00000000v001',
            recipeId: '00000000-0000-4000-8000-00000000r001',
            versionNumber: 3,
            baseVersion: 2,
            s3Key: null,
            createdBy: expect.any(String),
            changeSummary: 'Initial version',
            editorDisplayName: 'chef-anna',
            editorUsername: 'chef_anna',
            createdAt: '2026-01-15T12:00:00.000Z',
        });
        expect(result).not.toHaveProperty('snapshot');
    });
});

describe('mapAuthorHandle', () => {
    it('maps an author-handle row with an ISO sourceTimestamp', () => {
        const result = mapAuthorHandle(makeAuthorHandleRow());

        expect(result).toEqual({
            userId: expect.any(String),
            displayName: 'Chef Anna',
            username: 'chef_anna',
            sourceTimestamp: '2026-02-20T09:30:00.000Z',
        });
    });
});
