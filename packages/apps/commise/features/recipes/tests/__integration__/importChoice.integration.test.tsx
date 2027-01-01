/**
 * The public version's hook over the REAL `RecipeServiceClient` (its paths, bodies and zod parsing) and a route double
 * that keeps the item's and the job's state, as the service would. Each case walks one way of the client brainstorm.
 */
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import { RecipeServiceProvider } from '@kitchensink/recipe-service-client/hooks';
import type { PublicVersionOffer } from '@kitchensink/schema-recipe';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    IMPORT_ID,
    JOB_ID,
    makeImportBody,
    makeJob,
    OFFERS,
    RECIPE_ID,
} from '../../src/import/choice/__fixtures__/choiceFacts.js';
import type { ImportChoiceEntry } from '../../src/import/choice/importChoiceMachine.js';
import { useImportChoice } from '../../src/import/choice/useImportChoice.js';
import { json, twoOrigins } from './twoOrigins.js';
import type { RecordedRequest } from './twoOrigins.js';

const ITEM: ImportChoiceEntry = { kind: 'item', importId: IMPORT_ID, ordinal: 0 };
const RECIPE: ImportChoiceEntry = { kind: 'recipe', recipeId: RECIPE_ID };
const PUBLIC_ID = '00000000-0000-4000-8000-0000000000c3';

type JobState = Parameters<typeof makeJob>[0];

/** The service's side of one item: what the reads answer, and what each command changes. */
function service() {
    const state: {
        stage: 'matched' | 'saved';
        job: JobState | undefined;
        attempts: number;
        offer: PublicVersionOffer;
        unread: boolean;
    } = { stage: 'matched', job: undefined, attempts: 1, offer: OFFERS.choice, unread: false };

    const recipe = (request: RecordedRequest) => {
        const { method, path } = request;

        if (path === '/api/v1/recipes/private-slots') {
            return json({ kind: 'limited', used: 0, limit: 3 });
        }

        if (path.endsWith('/offer')) {
            return json({ offer: state.offer });
        }

        if (path.endsWith('/publish')) {
            state.job = 'published';
            state.stage = 'saved';

            return json({ recipeId: PUBLIC_ID }, 201);
        }

        if (method === 'POST') {
            if (state.unread) {
                state.unread = false;
                const lines = [{ place: 0, text: 'a glug' }];

                return json({ code: 'LINES_UNREAD', message: 'no', details: { lines } }, 422);
            }

            state.job = 'writing';
            // "Both" saves her own copy in the same step.
            state.stage = JSON.stringify(request.body).includes('"both"') ? 'saved' : state.stage;

            return json({ jobId: JOB_ID, state: 'pending' }, 202);
        }

        if (path.startsWith('/api/v1/import/')) {
            const saved = state.stage === 'saved';

            return json(
                makeImportBody({
                    stage: state.stage,
                    recipeId: saved ? RECIPE_ID : null,
                    jobState: state.job === 'unrecognised' ? 'writing' : state.job,
                    offer: state.offer,
                }),
            );
        }

        if (state.job === 'unrecognised') {
            return json({ state: 'aNewState', attempts: 1 });
        }

        return json(makeJob(state.job ?? 'writing', state.attempts));
    };

    return { state, ...twoOrigins({ recipe }) };
}

function open(entry: ImportChoiceEntry, world = service()) {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const host = {
        openRecipe: vi.fn(),
        leave: vi.fn(),
        saveRecipe: vi.fn(() => Promise.resolve()),
        announce: vi.fn(),
        isOnline: () => onlineManager.isOnline(),
    };
    const wrapper = ({ children }: { readonly children?: ReactNode }) =>
        createElement(
            QueryClientProvider,
            { client: queryClient },
            createElement(RecipeServiceProvider, { client: world.recipes, children }),
        );
    const view = renderHook(() => useImportChoice({ entry, host }), { wrapper });
    const sent = () => world.sentTo('recipe').filter(({ method }) => method === 'POST');

    return { ...view, world, host, sent };
}

type Opened = ReturnType<typeof open>;

const pass = (ms = 50) => act(() => vi.advanceTimersByTimeAsync(ms));

const press = async (view: Opened, run: (choice: Opened['result']['current']) => void) => {
    act(() => {
        run(view.result.current);
    });
    await pass();
};

const kind = (view: Opened) => view.result.current.screen.kind;

/** The worker finishes, and the next poll finds it. */
async function finishWriting(view: Opened, state: JobState = 'ready') {
    view.world.state.job = state;
    await pass(5000);
}

const startAs = async (view: Opened, choice: 'public' | 'both') => {
    act(() => {
        view.result.current.actions.select(choice);
    });
    await press(view, (current) => {
        current.actions.continueChoice();
    });
};

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    cleanup();
    onlineManager.setOnline(true);
    vi.useRealTimers();
});

describe('the public version on the wire (integration)', () => {
    it('names the unread lines, then writes, shows and publishes the version she read', async () => {
        const view = open(ITEM);
        view.world.state.unread = true;
        await pass();

        await startAs(view, 'public');
        expect(view.result.current.screen).toEqual({ kind: 'unreadLines', lines: [{ place: 0, text: 'a glug' }] });

        await press(view, (choice) => {
            choice.actions.press('back');
        });
        act(() => {
            view.result.current.actions.toggleLeaveOut(0);
        });
        await startAs(view, 'public');
        expect(kind(view)).toBe('writing');
        await finishWriting(view);
        await press(view, (choice) => {
            choice.actions.publish();
        });

        expect(view.result.current.screen).toEqual({ kind: 'done', recipeId: PUBLIC_ID, replayed: false });
        expect(view.sent().map(({ body }) => body)).toEqual([
            { choice: 'public', shownOffer: OFFERS.choice },
            { choice: 'public', shownOffer: OFFERS.choice, leaveOut: [0] },
            {
                title: 'Soup',
                steps: [{ text: 'Boil it.' }],
                shownOffer: OFFERS.choice,
                shownVersion: 'v1',
            },
        ]);
    });

    it('shares a saved recipe with no choice page, and publishes', async () => {
        const view = open(RECIPE);
        await pass();

        await press(view, (choice) => {
            choice.actions.share();
        });
        expect(kind(view)).toBe('writing');
        await finishWriting(view);
        await press(view, (choice) => {
            choice.actions.publish();
        });

        expect(kind(view)).toBe('done');
        expect(view.sent()).toHaveLength(2);
    });

    it.each(['public', 'both'] as const)(
        '(%s) keeps saying that we write while offline, and shows the version on return',
        async (choice) => {
            const view = open(ITEM);
            await pass();
            await startAs(view, choice);

            act(() => {
                onlineManager.setOnline(false);
            });
            view.world.state.job = 'ready';
            await pass(20_000);
            expect(kind(view)).toBe('writing');
            act(() => {
                onlineManager.setOnline(true);
            });
            await pass(5000);

            expect(kind(view)).toBe('review');
            expect(view.sent()).toHaveLength(1);
        },
    );

    it('shows the page of an unknown state for a state the app does not know', async () => {
        const world = service();
        world.state.job = 'unrecognised';
        const view = open(ITEM, world);
        await pass();

        expect(kind(view)).toBe('unknown');
        expect(Object.keys(view.result.current.exits)).toEqual(['back']);
    });

    it('lets her keep a ready version when the switch has closed, and publishes nothing', async () => {
        const world = service();
        world.state.job = 'ready';
        world.state.offer = OFFERS.privateOnly;
        const view = open(ITEM, world);
        await pass();

        await press(view, (choice) => {
            choice.actions.publish();
        });

        expect(kind(view)).toBe('review');
        expect(view.result.current.exits.keepPrivate).toBeDefined();
        expect(view.sent()).toEqual([]);
    });

    it.each(['ready', 'failed', 'checkRefused'] as const)(
        'offers no new writing of a %s version after three',
        async (state) => {
            const world = service();
            world.state.job = state;
            world.state.attempts = 3;
            const view = open(ITEM, world);
            await pass();

            expect(view.result.current.exits.retry).toBeUndefined();
            expect(view.result.current.exits.back).toBeDefined();
        },
    );
});
