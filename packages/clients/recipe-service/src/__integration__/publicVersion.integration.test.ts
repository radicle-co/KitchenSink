/**
 * The public-version routes against a real in-process HTTP server, through the client's real transport: the paths as a
 * server receives them (one carries a number), the two good statuses of Publish, and a refusal with its details.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
    publishPublicVersionRequestSchema,
    startLaterPublicVersionRequestSchema,
    startPublicVersionRequestSchema,
} from '@kitchensink/schema-recipe';

import { FetchUnavailableError, PublicVersionRefusedError, RecipeServiceClient } from '../index.js';
import { resetContractSkewLatchForTests } from '../contractSkew.js';
import {
    FIXTURE_IMPORT_UUID,
    FIXTURE_JOB_UUID,
    FIXTURE_PRIVATE_RECIPE_UUID,
    FIXTURE_PUBLIC_RECIPE_UUID,
} from '../__fixtures__/publicVersion.js';
import { startServer } from './utils/testServer.js';
import type { TestServer } from './utils/testServer.js';

const SHOWN = { kind: 'choice', credit: 'free' } as const;
const STARTED = { jobId: FIXTURE_JOB_UUID, state: 'pending' };

describe('public versions (integration, real HTTP server)', () => {
    let server: TestServer | undefined;

    beforeEach(() => {
        resetContractSkewLatchForTests();
    });

    afterEach(async () => {
        await server?.close();
        server = undefined;
    });

    /** A client over the real transport — no fetch double anywhere in this file. */
    function clientFor(booted: TestServer): RecipeServiceClient {
        return new RecipeServiceClient({ baseUrl: booted.baseUrl, token: 'tok' });
    }

    it('starts on both routes, the item ordinal as a path segment', async () => {
        server = await startServer([{ status: 202, json: STARTED }]);
        const client = clientFor(server);

        await client.startPublicVersion({
            target: 'item',
            importId: FIXTURE_IMPORT_UUID,
            ordinal: 17,
            request: { choice: 'public', shownOffer: SHOWN },
        });
        await client.startPublicVersion({
            target: 'recipe',
            recipeId: FIXTURE_PRIVATE_RECIPE_UUID,
            request: { shownOffer: SHOWN },
        });

        const item = server.received.at(0);
        const later = server.received.at(1);
        expect([item?.url, later?.url]).toEqual([
            `/api/v1/import/${FIXTURE_IMPORT_UUID}/items/17/public-version`,
            `/api/v1/recipes/${FIXTURE_PRIVATE_RECIPE_UUID}/public-version`,
        ]);
        expect(startPublicVersionRequestSchema.parse(JSON.parse(item?.body ?? ''))).toEqual({
            choice: 'public',
            shownOffer: SHOWN,
        });
        expect(startLaterPublicVersionRequestSchema.parse(JSON.parse(later?.body ?? ''))).toEqual({
            shownOffer: SHOWN,
        });
    });

    it('tells a first Publish (201) from a repeated one (200)', async () => {
        const recipe = { recipeId: FIXTURE_PUBLIC_RECIPE_UUID };
        server = await startServer([
            { status: 201, json: recipe },
            { status: 200, json: recipe },
        ]);
        const client = clientFor(server);
        const request = { title: 'Soup', steps: [{ text: 'Boil it.' }], shownOffer: SHOWN, shownVersion: 'v1' };

        await expect(client.publishPublicVersion(FIXTURE_JOB_UUID, request)).resolves.toEqual({
            ...recipe,
            replayed: false,
        });
        await expect(client.publishPublicVersion(FIXTURE_JOB_UUID, request)).resolves.toEqual({
            ...recipe,
            replayed: true,
        });
        expect(server.received[0]?.url).toBe(`/api/v1/public-version-jobs/${FIXTURE_JOB_UUID}/publish`);
        expect(publishPublicVersionRequestSchema.parse(JSON.parse(server.received[0]?.body ?? ''))).toEqual(request);
    });

    const TIMEOUT_MS = 30;
    const PUBLISH = { title: 'Soup', steps: [{ text: 'Boil it.' }], shownOffer: SHOWN, shownVersion: 'v1' };

    it.each<[string, (client: RecipeServiceClient) => Promise<unknown>]>([
        [
            'Start',
            (client) =>
                client.startPublicVersion({
                    target: 'recipe',
                    recipeId: FIXTURE_PRIVATE_RECIPE_UUID,
                    request: { shownOffer: SHOWN },
                }),
        ],
        ['Publish', (client) => client.publishPublicVersion(FIXTURE_JOB_UUID, PUBLISH)],
        ['keep private', (client) => client.keepPrivatePublicVersion(FIXTURE_JOB_UUID)],
        ['Retry', (client) => client.retryPublicVersion(FIXTURE_JOB_UUID)],
        ['Cancel', (client) => client.cancelPublicVersionJob(FIXTURE_JOB_UUID)],
    ])('never sends %s once its time is spent on the token', async (_name, command) => {
        server = await startServer([{ status: 200, json: STARTED }]);
        const client = new RecipeServiceClient({
            baseUrl: server.baseUrl,
            token: () =>
                new Promise((resolve) => {
                    setTimeout(resolve, TIMEOUT_MS * 5, 'tok');
                }),
            timeoutMs: TIMEOUT_MS,
        });

        await expect(command(client)).rejects.toBeInstanceOf(FetchUnavailableError);
        expect(server.received).toEqual([]);
    });

    it('maps a real refusal, with its details, to the typed error', async () => {
        server = await startServer([
            {
                status: 409,
                json: { code: 'ITEM_SAVED', message: 'Saved.', details: { recipeId: FIXTURE_PRIVATE_RECIPE_UUID } },
            },
        ]);

        const failure = await clientFor(server)
            .cancelPublicVersionJob(FIXTURE_JOB_UUID)
            .catch((thrown: unknown) => thrown);

        expect(failure).toBeInstanceOf(PublicVersionRefusedError);
        expect(failure).toMatchObject({
            status: 409,
            refusal: { code: 'ITEM_SAVED', details: { recipeId: FIXTURE_PRIVATE_RECIPE_UUID } },
        });
    });
});
