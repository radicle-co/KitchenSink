// @vitest-environment jsdom
/**
 * The public-version hooks: the call each drives, what it reads again, when the job is polled, and that a command is
 * sent at the press or not at all. Written from `specs/003B-public-rewrite/contracts/publicVersion.api.md`.
 * That no command is sent again by itself is proved against the app's own query client, in `@commise/query`.
 */
import { act, cleanup } from '@testing-library/react';
import { onlineManager, useQuery } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PUBLIC_VERSION_JOB_STATES } from '@kitchensink/recipe-core';
import { publicVersionJobResponseSchema } from '@kitchensink/schema-recipe';
import type { PublicVersionJobResponse } from '@kitchensink/schema-recipe';

import { RecipeServiceClient } from '../client.js';
import { NotFoundError, ServiceUnreachableError } from '../errors.js';
import {
    useCancelPublicVersionJob,
    useKeepPrivatePublicVersion,
    usePublicVersionJob,
    usePublicVersionOffer,
    usePublishPublicVersion,
    useRetryPublicVersion,
    useStartPublicVersion,
} from '../hooks.js';
import { recipeServiceKeys } from '../queries.js';
import { makeChoiceOffer, makeReadyJob, makeWritingJob } from '../__fixtures__/publicVersion.js';
import { expectedProbes, invalidatedProbes, seedCacheProbes } from './utils/cacheProbes.js';
import type { CacheProbeName } from './utils/cacheProbes.js';
import { stubFetch } from './utils/fetchDouble.js';
import { makeGuardedClient, makeTestQueryClient, renderRecipeHook } from './utils/hookHarness.js';

const SHOWN = { kind: 'choice', credit: 'free' } as const;
const PUBLISH = { title: 'Soup', steps: [{ text: 'Boil it.' }], shownOffer: SHOWN, shownVersion: 'v1' };
const STARTED = { jobId: 'job_a', state: 'pending' } as const;
const EVERY_RECIPE_READ: readonly CacheProbeName[] = [
    'privateSlots',
    'recipeA',
    'recipeAPhotos',
    'recipeAVersions',
    'recipeB',
    'recipeList',
    'recipeSearch',
];
const BOTH_IMPORTS: readonly CacheProbeName[] = ['importItem', 'otherImportItem'];
const RECIPE_A: readonly CacheProbeName[] = ['recipeA', 'recipeAPhotos', 'recipeAVersions'];

function render<TResult>(hook: () => TResult, client: RecipeServiceClient = makeGuardedClient()) {
    const queryClient = makeTestQueryClient();
    seedCacheProbes(queryClient);

    return renderRecipeHook(hook, { client, queryClient });
}

/** Let timers and the promises they start run for `ms`. */
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

/** The query client tells React on a timer of its own, so give it one before reading what the hook renders. */
const rendered = () => pass(10);

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    cleanup();
    onlineManager.setOnline(true);
    vi.useRealTimers();
    vi.restoreAllMocks();
});

/** Every command: how it is pressed, which client method it drives with what, and what is read again after it. */
const COMMANDS = [
    {
        name: 'Start from an item, public only',
        answers: (client: RecipeServiceClient) => vi.spyOn(client, 'startPublicVersion').mockResolvedValue(STARTED),
        use: () => {
            const start = useStartPublicVersion();

            return () => {
                start.mutate({
                    target: 'item',
                    importId: 'imp_a',
                    ordinal: 0,
                    request: { choice: 'public', shownOffer: SHOWN },
                });
            };
        },
        sent: [{ target: 'item', importId: 'imp_a', ordinal: 0, request: { choice: 'public', shownOffer: SHOWN } }],
        readAgain: ['publicVersionJob', ...BOTH_IMPORTS],
    },
    {
        name: 'Start from an item, both',
        answers: (client: RecipeServiceClient) => vi.spyOn(client, 'startPublicVersion').mockResolvedValue(STARTED),
        use: () => {
            const start = useStartPublicVersion();

            return () => {
                start.mutate({
                    target: 'item',
                    importId: 'imp_a',
                    ordinal: 0,
                    request: { choice: 'both', shownOffer: SHOWN },
                });
            };
        },
        sent: [{ target: 'item', importId: 'imp_a', ordinal: 0, request: { choice: 'both', shownOffer: SHOWN } }],
        readAgain: ['publicVersionJob', ...BOTH_IMPORTS, ...EVERY_RECIPE_READ],
    },
    {
        name: 'Start from a saved recipe',
        answers: (client: RecipeServiceClient) => vi.spyOn(client, 'startPublicVersion').mockResolvedValue(STARTED),
        use: () => {
            const start = useStartPublicVersion();

            return () => {
                start.mutate({ target: 'recipe', recipeId: 'rec_a', request: { shownOffer: SHOWN } });
            };
        },
        sent: [{ target: 'recipe', recipeId: 'rec_a', request: { shownOffer: SHOWN } }],
        readAgain: ['publicVersionJob', ...BOTH_IMPORTS, ...RECIPE_A],
    },
    {
        name: 'Publish',
        answers: (client: RecipeServiceClient) =>
            vi.spyOn(client, 'publishPublicVersion').mockResolvedValue({ recipeId: 'rec_pub', replayed: false }),
        use: () => {
            const publish = usePublishPublicVersion();

            return () => {
                publish.mutate({ jobId: 'job_a', request: PUBLISH });
            };
        },
        sent: ['job_a', PUBLISH],
        readAgain: ['publicVersionJob', ...BOTH_IMPORTS, ...EVERY_RECIPE_READ],
    },
    {
        name: 'Keep private',
        answers: (client: RecipeServiceClient) =>
            vi.spyOn(client, 'keepPrivatePublicVersion').mockResolvedValue({ recipeId: 'rec_new' }),
        use: () => {
            const keep = useKeepPrivatePublicVersion();

            return () => {
                keep.mutate('job_a');
            };
        },
        sent: ['job_a'],
        readAgain: ['publicVersionJob', ...BOTH_IMPORTS, ...EVERY_RECIPE_READ],
    },
    {
        name: 'Retry',
        answers: (client: RecipeServiceClient) =>
            vi.spyOn(client, 'retryPublicVersion').mockResolvedValue({ state: 'pending' }),
        use: () => {
            const retry = useRetryPublicVersion();

            return () => {
                retry.mutate('job_a');
            };
        },
        sent: ['job_a'],
        readAgain: ['publicVersionJob', ...BOTH_IMPORTS],
    },
    {
        name: 'Cancel with a private copy',
        answers: (client: RecipeServiceClient) =>
            vi.spyOn(client, 'cancelPublicVersionJob').mockResolvedValue({ state: 'cancelled' }),
        use: () => {
            const cancel = useCancelPublicVersionJob();

            return () => {
                cancel.mutate({ jobId: 'job_a', recipeId: 'rec_a' });
            };
        },
        sent: ['job_a'],
        readAgain: ['publicVersionJob', ...BOTH_IMPORTS, ...RECIPE_A],
    },
    {
        name: 'Cancel that finds the job published',
        answers: (client: RecipeServiceClient) =>
            vi.spyOn(client, 'cancelPublicVersionJob').mockResolvedValue({ state: 'published' }),
        use: () => {
            const cancel = useCancelPublicVersionJob();

            return () => {
                cancel.mutate({ jobId: 'job_a', recipeId: undefined });
            };
        },
        sent: ['job_a'],
        readAgain: ['publicVersionJob', ...BOTH_IMPORTS, ...EVERY_RECIPE_READ],
    },
    {
        name: 'Cancel without one',
        answers: (client: RecipeServiceClient) =>
            vi.spyOn(client, 'cancelPublicVersionJob').mockResolvedValue({ state: 'cancelled' }),
        use: () => {
            const cancel = useCancelPublicVersionJob();

            return () => {
                cancel.mutate({ jobId: 'job_a', recipeId: undefined });
            };
        },
        sent: ['job_a'],
        readAgain: ['publicVersionJob', ...BOTH_IMPORTS],
    },
] as const;

describe.each(COMMANDS)('$name', ({ answers, use, sent, readAgain }) => {
    it('drives the client and reads again exactly what it changed', async () => {
        const client = makeGuardedClient();
        const call = answers(client);
        const { result, queryClient } = render(use, client);

        act(() => {
            result.current();
        });
        await pass(0);

        expect(call.mock.calls).toEqual([sent]);
        expect(invalidatedProbes(queryClient)).toEqual(expectedProbes(readAgain));
    });

    it('is attempted at the press without a connection, and never later', async () => {
        const client = makeGuardedClient();
        const call = answers(client).mockRejectedValue(new ServiceUnreachableError());
        const { result } = render(use, client);
        onlineManager.setOnline(false);

        act(() => {
            result.current();
        });
        await pass(0);
        expect(call).toHaveBeenCalledTimes(1);

        act(() => {
            onlineManager.setOnline(true);
        });
        await pass(60_000);
        expect(call).toHaveBeenCalledTimes(1);
    });
});

describe('usePublicVersionJob', () => {
    /** A client whose job read gives each answer in turn, the last one for good. */
    function readsInTurn(...answers: readonly (PublicVersionJobResponse | Error)[]) {
        const client = makeGuardedClient();
        const read = vi.spyOn(client, 'getPublicVersionJob');

        for (const answer of answers) {
            read.mockImplementationOnce(() =>
                answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer),
            );
        }

        const last = answers.at(-1);

        if (last !== undefined && !(last instanceof Error)) {
            read.mockResolvedValue(last);
        } else {
            read.mockRejectedValue(last);
        }

        return { client, read };
    }

    it('reads every 4 seconds while the job is written, and stops when it rests', async () => {
        const { client, read } = readsInTurn(makeWritingJob(), makeWritingJob(), makeReadyJob());
        const { result } = render(() => usePublicVersionJob('job_a'), client);

        await pass(0);
        await pass(3_999);
        expect(read).toHaveBeenCalledTimes(1);
        await pass(1);
        expect(read).toHaveBeenCalledTimes(2);
        await pass(4_000);
        await rendered();
        expect(result.current.data?.state).toBe('ready');
        await pass(60_000);
        expect(read).toHaveBeenCalledTimes(3);
    });

    it.each(PUBLIC_VERSION_JOB_STATES)('reads a %s job again only while it can move by itself', async (state) => {
        const job = state === 'ready' ? makeReadyJob() : publicVersionJobResponseSchema.parse({ state, attempts: 1 });
        const { client, read } = readsInTurn(job);
        render(() => usePublicVersionJob('job_a'), client);

        await pass(0);
        await pass(4_000);

        expect(read).toHaveBeenCalledTimes(state === 'pending' || state === 'writing' ? 2 : 1);
    });

    it('stops when the job is gone', async () => {
        const { client, read } = readsInTurn(makeWritingJob(), new NotFoundError());
        render(() => usePublicVersionJob('job_a'), client);

        await pass(0);
        await pass(60_000);

        expect(read).toHaveBeenCalledTimes(2);
    });

    it('goes on after an outage, which says nothing about the job', async () => {
        const { client, read } = readsInTurn(makeWritingJob(), new ServiceUnreachableError(), makeReadyJob());
        const { result } = render(() => usePublicVersionJob('job_a'), client);

        await pass(0);
        await pass(8_000);
        await rendered();

        expect(read).toHaveBeenCalledTimes(3);
        expect(result.current.data?.state).toBe('ready');
    });

    it('reads a state of a newer server as unrecognised, and does not poll it', async () => {
        const fetchMock = stubFetch(200, { state: 'newState', attempts: 0 });
        const client = new RecipeServiceClient({
            baseUrl: 'https://recipes.example.test',
            token: 'tok',
            fetch: fetchMock,
        });
        const read = vi.spyOn(client, 'getPublicVersionJob');
        const { result } = render(() => usePublicVersionJob('job_a'), client);

        await pass(0);
        await pass(60_000);

        expect(result.current.data?.state).toBe('unrecognised');
        expect(read).toHaveBeenCalledTimes(1);
    });

    it('asks nothing for an empty id', async () => {
        const { client, read } = readsInTurn(makeReadyJob());
        render(() => usePublicVersionJob(''), client);

        await pass(0);

        expect(read).not.toHaveBeenCalled();
    });

    it('drops a first read that a command overtook, and reads again', async () => {
        // A job with no seeded probe, so the command meets a first read that holds nothing yet.
        const client = makeGuardedClient();
        const read = vi
            .spyOn(client, 'getPublicVersionJob')
            .mockReturnValueOnce(new Promise(() => undefined))
            .mockResolvedValue(makeWritingJob());
        vi.spyOn(client, 'retryPublicVersion').mockResolvedValue({ state: 'pending' });
        const { result } = render(
            () => ({ job: usePublicVersionJob('job_c'), retry: useRetryPublicVersion() }),
            client,
        );
        await pass(0);

        act(() => {
            result.current.retry.mutate('job_c');
        });
        await pass(0);

        expect(read).toHaveBeenCalledTimes(2);
        expect(result.current.job.data?.state).toBe('writing');
    });
});

describe('useStartPublicVersion', () => {
    it('drops a first read of the item that Start overtook, and reads again', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'startPublicVersion').mockResolvedValue(STARTED);
        const readItem = vi
            .fn<() => Promise<string>>()
            .mockReturnValueOnce(new Promise(() => undefined))
            .mockResolvedValue('after Start');
        const { result } = render(() => {
            const { data } = useQuery({ queryKey: recipeServiceKeys.importItem('imp_c', 0), queryFn: readItem });

            return { data, start: useStartPublicVersion() };
        }, client);
        await pass(0);

        act(() => {
            result.current.start.mutate({
                target: 'item',
                importId: 'imp_c',
                ordinal: 0,
                request: { choice: 'public', shownOffer: SHOWN },
            });
        });
        await pass(0);
        await rendered();

        expect(result.current.data).toBe('after Start');
    });
});

describe('usePublicVersionOffer', () => {
    it('asks nothing until the press, and keeps nothing after the page', async () => {
        const client = makeGuardedClient();
        const read = vi.spyOn(client, 'getPublicVersionOffer').mockResolvedValue(makeChoiceOffer());
        // Read while rendering, as a page does: the query client renders again only for what was read.
        const { result, queryClient, unmount } = render(() => {
            const { data, refetch } = usePublicVersionOffer('rec_a');

            return { data, refetch };
        }, client);
        await pass(0);
        expect(read).not.toHaveBeenCalled();

        await act(() => result.current.refetch());
        await rendered();
        expect(result.current.data).toEqual(makeChoiceOffer());

        unmount();
        await pass(0);
        expect(
            queryClient.getQueryCache().findAll({ queryKey: ['recipe-service', 'public-version-offer', 'rec_a'] }),
        ).toHaveLength(0);
    });

    it('answers, not fails, when the offer holds a word that this app does not know', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'getPublicVersionOffer').mockResolvedValue({});
        const { result } = render(() => {
            const { data, isSuccess, refetch } = usePublicVersionOffer('rec_a');

            return { data, isSuccess, refetch };
        }, client);

        await act(() => result.current.refetch());
        await rendered();

        expect(result.current.isSuccess).toBe(true);
        expect(result.current.data?.offer).toBeUndefined();
    });
});
