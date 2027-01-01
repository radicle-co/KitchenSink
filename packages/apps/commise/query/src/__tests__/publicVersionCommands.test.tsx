// @vitest-environment jsdom
/**
 * A public-version command goes out once. The app's own query client repeats a write that the server refused without
 * processing it, and a mutation goes on after its page is gone, so a repeated Publish could put a recipe out seconds
 * after the cook had left. The app's real query client, the real hooks and the real recipe client run here, over a
 * stubbed `fetch`.
 */
import { onlineManager, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import { createElement } from 'react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RecipeServiceClient } from '@kitchensink/recipe-service-client';
import {
    RecipeServiceProvider,
    useCancelPublicVersionJob,
    useKeepPrivatePublicVersion,
    usePublicVersionOffer,
    usePublishPublicVersion,
    useRetryPublicVersion,
    useStartPublicVersion,
} from '@kitchensink/recipe-service-client/hooks';

import { createAppQueryClient } from '../queryClient.js';

const JOB_ID = '00000000-0000-4000-8000-00000000e001';
const SHOWN = { kind: 'choice', credit: 'free' } as const;

function useStartCommand() {
    const start = useStartPublicVersion();

    return () => {
        start.mutate({ target: 'recipe', recipeId: 'recipe', request: { shownOffer: SHOWN } });
    };
}

function usePublishCommand() {
    const publish = usePublishPublicVersion();

    return () => {
        publish.mutate({
            jobId: JOB_ID,
            request: { title: 'Soup', steps: [{ text: 'Boil it.' }], shownOffer: SHOWN, shownVersion: 'v1' },
        });
    };
}

function useKeepCommand() {
    const keep = useKeepPrivatePublicVersion();

    return () => {
        keep.mutate(JOB_ID);
    };
}

function useRetryCommand() {
    const retry = useRetryPublicVersion();

    return () => {
        retry.mutate(JOB_ID);
    };
}

function useCancelCommand() {
    const cancel = useCancelPublicVersionJob();

    return () => {
        cancel.mutate({ jobId: JOB_ID, recipeId: undefined });
    };
}

/** Each command, as its page presses it. */
const COMMANDS = {
    Start: useStartCommand,
    Publish: usePublishCommand,
    'Keep private': useKeepCommand,
    Retry: useRetryCommand,
    Cancel: useCancelCommand,
};

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    cleanup();
    onlineManager.setOnline(true);
    vi.useRealTimers();
});

/** The app's providers, over a recipe client whose `fetch` is `fetchStub`. */
function appOver(fetchStub: typeof fetch) {
    const client = new RecipeServiceClient({
        baseUrl: 'https://recipes.example.test',
        token: 'tok',
        fetch: fetchStub,
    });
    const queryClient = createAppQueryClient('browser');

    return ({ children }: { readonly children: ReactNode }) =>
        createElement(
            QueryClientProvider,
            { client: queryClient },
            createElement(RecipeServiceProvider, { client, children }),
        );
}

describe('the offer read through the app query client', () => {
    it('fails without a connection, and does not wait for one', async () => {
        onlineManager.setOnline(false);
        const fetchStub = vi.fn<typeof fetch>(() => Promise.reject(new TypeError('Failed to fetch')));
        const { result } = renderHook(
            () => {
                const { refetch } = usePublicVersionOffer('recipe');

                return refetch;
            },
            { wrapper: appOver(fetchStub) },
        );
        let failed: boolean | undefined;

        act(() => {
            void result.current().then((answer) => {
                failed = answer.isError;
            });
        });
        await act(() => vi.runAllTimersAsync());

        expect(failed).toBe(true);
    });
});

describe.each(Object.entries(COMMANDS))('%s through the app query client', (_name, useCommand) => {
    it.each([
        ['a bare 503', (): Response => new Response(null, { status: 503 })],
        [
            'a 429 that asks for 5 seconds',
            (): Response => new Response(null, { status: 429, headers: { 'retry-after': '5' } }),
        ],
    ])('is sent once when it is answered with %s', async (_answer, respond) => {
        const fetchStub = vi.fn<typeof fetch>(() => Promise.resolve(respond()));
        const { result } = renderHook(useCommand, { wrapper: appOver(fetchStub) });

        act(() => {
            result.current();
        });
        await act(() => vi.runAllTimersAsync());

        // The client also asks `/health` after an answer; only the command's own requests are counted.
        const commands = fetchStub.mock.calls.filter(([sentTo]) => sentTo instanceof Request);
        expect(commands).toHaveLength(1);
    });
});
