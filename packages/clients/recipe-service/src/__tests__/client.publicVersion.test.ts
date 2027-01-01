/**
 * The public-version transport: method, path, body and every good status of each route, written from
 * `specs/003B-public-rewrite/contracts/publicVersion.api.md`. A body that breaks its request schema sends nothing.
 */
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import {
    publishPublicVersionRequestSchema,
    startLaterPublicVersionRequestSchema,
    startPublicVersionRequestSchema,
} from '@kitchensink/schema-recipe';

import { InvalidRequestError, RecipeServiceClient } from '../index.js';
import {
    FIXTURE_IMPORT_UUID,
    FIXTURE_JOB_UUID,
    FIXTURE_PRIVATE_RECIPE_UUID,
    FIXTURE_PUBLIC_RECIPE_UUID,
    makeChoiceOffer,
    makeReadyJob,
} from '../__fixtures__/publicVersion.js';
import { callsOf, requestAt, stubFetch } from './utils/fetchDouble.js';

const BASE = 'https://recipes.example.test';
const JOB = `${BASE}/api/v1/public-version-jobs/${FIXTURE_JOB_UUID}`;
const SHOWN = { kind: 'choice', credit: 'free' } as const;
const STARTED = { jobId: FIXTURE_JOB_UUID, state: 'pending' };
const PUBLISH_BODY = { title: 'Soup', steps: [{ text: 'Boil it.' }], shownOffer: SHOWN, shownVersion: 'v1' };

function makeClient(fetchMock: typeof fetch): RecipeServiceClient {
    return new RecipeServiceClient({ baseUrl: BASE, token: 'tok', fetch: fetchMock });
}

/** The one request the double received: method, URL, and its body read with the route's published schema. */
function sent(fetchMock: typeof fetch, schema?: z.ZodType): { method: string; url: string; body: unknown } {
    expect(callsOf(fetchMock)).toHaveLength(1);
    const { method, url, body } = requestAt(fetchMock);

    return { method, url, body: schema === undefined || body === undefined ? body : schema.parse(JSON.parse(body)) };
}

describe('RecipeServiceClient — public versions', () => {
    it('starts from an import item (202)', async () => {
        const fetchMock = stubFetch(202, STARTED);
        const request = { choice: 'both' as const, shownOffer: SHOWN, leaveOut: [1] };

        const job = await makeClient(fetchMock).startPublicVersion({
            target: 'item',
            importId: FIXTURE_IMPORT_UUID,
            ordinal: 3,
            request,
        });

        expect(job).toEqual(STARTED);
        expect(sent(fetchMock, startPublicVersionRequestSchema)).toEqual({
            method: 'POST',
            url: `${BASE}/api/v1/import/${FIXTURE_IMPORT_UUID}/items/3/public-version`,
            body: request,
        });
    });

    it('starts from a saved recipe on the later route (202)', async () => {
        const fetchMock = stubFetch(202, STARTED);

        await makeClient(fetchMock).startPublicVersion({
            target: 'recipe',
            recipeId: FIXTURE_PRIVATE_RECIPE_UUID,
            request: { shownOffer: SHOWN },
        });

        expect(sent(fetchMock, startLaterPublicVersionRequestSchema)).toEqual({
            method: 'POST',
            url: `${BASE}/api/v1/recipes/${FIXTURE_PRIVATE_RECIPE_UUID}/public-version`,
            body: { shownOffer: SHOWN },
        });
    });

    it('reads a job (200)', async () => {
        const job = makeReadyJob();
        const fetchMock = stubFetch(200, job);

        await expect(makeClient(fetchMock).getPublicVersionJob(FIXTURE_JOB_UUID)).resolves.toEqual(job);
        expect(sent(fetchMock)).toMatchObject({ method: 'GET', url: JOB });
    });

    it.each([
        [201, false],
        [200, true],
    ])('publishes: %i says whether an earlier Publish had already done it', async (status, replayed) => {
        const fetchMock = stubFetch(status, { recipeId: FIXTURE_PUBLIC_RECIPE_UUID });

        const result = await makeClient(fetchMock).publishPublicVersion(FIXTURE_JOB_UUID, PUBLISH_BODY);

        expect(result).toEqual({ recipeId: FIXTURE_PUBLIC_RECIPE_UUID, replayed });
        expect(sent(fetchMock, publishPublicVersionRequestSchema)).toEqual({
            method: 'POST',
            url: `${JOB}/publish`,
            body: PUBLISH_BODY,
        });
    });

    it.each([201, 200])('keeps a private copy (%i)', async (status) => {
        const fetchMock = stubFetch(status, { recipeId: FIXTURE_PRIVATE_RECIPE_UUID });

        await expect(makeClient(fetchMock).keepPrivatePublicVersion(FIXTURE_JOB_UUID)).resolves.toEqual({
            recipeId: FIXTURE_PRIVATE_RECIPE_UUID,
        });
        expect(sent(fetchMock)).toEqual({ method: 'POST', url: `${JOB}/keepPrivate`, body: undefined });
    });

    it('retries (202)', async () => {
        const fetchMock = stubFetch(202, { state: 'pending' });

        await expect(makeClient(fetchMock).retryPublicVersion(FIXTURE_JOB_UUID)).resolves.toEqual({
            state: 'pending',
        });
        expect(sent(fetchMock)).toEqual({ method: 'POST', url: `${JOB}/retry`, body: undefined });
    });

    it('cancels (200)', async () => {
        const fetchMock = stubFetch(200, { state: 'cancelled' });

        await expect(makeClient(fetchMock).cancelPublicVersionJob(FIXTURE_JOB_UUID)).resolves.toEqual({
            state: 'cancelled',
        });
        expect(sent(fetchMock)).toEqual({ method: 'POST', url: `${JOB}/cancel`, body: undefined });
    });

    it('reads the later route offer (200), whole, so an offer with a newer word stays an answer', async () => {
        const fetchMock = stubFetch(200, makeChoiceOffer());

        await expect(makeClient(fetchMock).getPublicVersionOffer(FIXTURE_PRIVATE_RECIPE_UUID)).resolves.toEqual(
            makeChoiceOffer(),
        );
        expect(sent(fetchMock)).toMatchObject({
            method: 'GET',
            url: `${BASE}/api/v1/recipes/${FIXTURE_PRIVATE_RECIPE_UUID}/public-version/offer`,
        });
        await expect(
            makeClient(stubFetch(200, { offer: { kind: 'newKind' } })).getPublicVersionOffer(
                FIXTURE_PRIVATE_RECIPE_UUID,
            ),
        ).resolves.toEqual({});
    });

    it('sends nothing for a Publish with a blank title, and for a Start with a repeated left-out place', async () => {
        const fetchMock = stubFetch(500);
        const client = makeClient(fetchMock);

        await expect(
            client.publishPublicVersion(FIXTURE_JOB_UUID, { ...PUBLISH_BODY, title: '  ' }),
        ).rejects.toBeInstanceOf(InvalidRequestError);
        await expect(
            client.startPublicVersion({
                target: 'item',
                importId: FIXTURE_IMPORT_UUID,
                ordinal: 0,
                request: { choice: 'public', shownOffer: SHOWN, leaveOut: [2, 2] },
            }),
        ).rejects.toBeInstanceOf(InvalidRequestError);
        expect(callsOf(fetchMock)).toHaveLength(0);
    });
});
