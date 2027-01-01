// @vitest-environment jsdom
/**
 * The hook over the real client hooks, with a double at the client: what goes out for a press, how often, and what the
 * page is afterwards. The rules: Back calls nothing, one command at a
 * time, nothing is sent later, and no delete for an item that is not a paste.
 */
import { act, cleanup, renderHook } from '@testing-library/react';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    NotFoundError,
    PrivateSlotsFullError,
    PublicVersionRefusedError,
    PrivateFoodsOnPublicRecipeError,
    ServiceUnreachableError,
} from '@kitchensink/recipe-service-client';
import { recipeServiceKeys, RecipeServiceProvider } from '@kitchensink/recipe-service-client/hooks';
import { createFakeRecipeServiceClient } from '@kitchensink/recipe-service-client/testing';
import { publicVersionRefusalSchema } from '@kitchensink/schema-recipe';
import type { PublicVersionJobResponse } from '@kitchensink/schema-recipe';

import { IMPORT_ID, JOB_ID, makeItemRead, makeJob, OFFERS, RECIPE_ID } from '../__fixtures__/choiceFacts.js';
import type { ImportChoiceEntry } from '../importChoiceMachine.js';
import { useImportChoice } from '../useImportChoice.js';

const ITEM: ImportChoiceEntry = { kind: 'item', importId: IMPORT_ID, ordinal: 0 };
const RECIPE: ImportChoiceEntry = { kind: 'recipe', recipeId: RECIPE_ID, jobId: JOB_ID };

const refused = (body: object) =>
    new PublicVersionRefusedError(409, publicVersionRefusalSchema.parse({ message: 'no', ...body }));

interface World {
    readonly item?: ReturnType<typeof makeItemRead>;
    readonly job?: PublicVersionJobResponse;
    readonly full?: boolean;
    /** The read that fails from the start. */
    readonly failing?: 'item' | 'job' | 'slots';
    readonly hanging?: 'slots';
    /** The cache of an earlier visit. */
    readonly queryClient?: QueryClient;
}

/** A client double that answers the reads from `world`, which a test may change between two reads. */
function setUp(entry: ImportChoiceEntry, world: World = {}) {
    const client = createFakeRecipeServiceClient();
    const state = { ...world };
    const spies = {
        item: vi.spyOn(client, 'getImportItem').mockImplementation(() => Promise.resolve(state.item ?? makeItemRead())),
        job: vi
            .spyOn(client, 'getPublicVersionJob')
            .mockImplementation(() => Promise.resolve(state.job ?? makeJob('writing'))),
        slots: vi.spyOn(client, 'getPrivateSlots').mockImplementation(() =>
            Promise.resolve({
                kind: 'limited',
                used: state.full === true ? 3 : 0,
                limit: 3,
            }),
        ),
        offer: vi.spyOn(client, 'getPublicVersionOffer').mockResolvedValue({ offer: OFFERS.choice }),
        start: vi.spyOn(client, 'startPublicVersion').mockResolvedValue({ jobId: JOB_ID, state: 'pending' }),
        publish: vi.spyOn(client, 'publishPublicVersion').mockResolvedValue({ recipeId: RECIPE_ID, replayed: false }),
        keep: vi.spyOn(client, 'keepPrivatePublicVersion').mockResolvedValue({ recipeId: RECIPE_ID }),
        retry: vi.spyOn(client, 'retryPublicVersion').mockResolvedValue({ state: 'pending' }),
        cancel: vi.spyOn(client, 'cancelPublicVersionJob').mockResolvedValue({ state: 'cancelled' }),
        remove: vi.spyOn(client, 'deleteImport').mockResolvedValue(),
    };

    if (world.hanging !== undefined) {
        spies[world.hanging].mockReturnValue(new Promise(() => {}));
    }

    if (world.failing !== undefined) {
        spies[world.failing].mockRejectedValue(new ServiceUnreachableError('down'));
    }

    const host = {
        openRecipe: vi.fn(),
        leave: vi.fn(),
        saveRecipe: vi.fn(() => Promise.resolve()),
        announce: vi.fn(),
        isOnline: () => onlineManager.isOnline(),
    };
    const queryClient = world.queryClient ?? new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { readonly children?: ReactNode }) =>
        createElement(
            QueryClientProvider,
            { client: queryClient },
            createElement(RecipeServiceProvider, { client, children }),
        );
    const view = renderHook(() => useImportChoice({ entry, host }), { wrapper });

    return { ...view, client, queryClient, spies, host, state };
}

type Setup = ReturnType<typeof setUp>;

/** Let the promises and timers of `ms` run. */
const pass = (ms = 20) => act(() => vi.advanceTimersByTimeAsync(ms));

const press = async (setup: Setup, run: (choice: Setup['result']['current']) => void) => {
    act(() => {
        run(setup.result.current);
    });
    await pass();
};

const kind = (setup: Setup) => setup.result.current.screen.kind;

async function opened(entry: ImportChoiceEntry, world: World = {}): Promise<Setup> {
    const setup = setUp(entry, world);
    await pass();

    return setup;
}

/** An answer that arrives after `ms`. */
function after<TData>(ms: number, data: TData): Promise<TData> {
    return new Promise((resolve) => {
        setTimeout(() => {
            resolve(data);
        }, ms);
    });
}

const readyItem = (): World => ({ item: makeItemRead({ jobState: 'ready' }), job: makeJob('ready') });

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    cleanup();
    onlineManager.setOnline(true);
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('useImportChoice — the poll', () => {
    it('polls while writing, stops on a resting state and on leaving', async () => {
        const setup = await opened(RECIPE);

        await pass(8000);
        expect(setup.spies.job.mock.calls.length).toBeGreaterThan(2);

        setup.state.job = makeJob('ready');
        await pass(4000);
        const atRest = setup.spies.job.mock.calls.length;
        await pass(20_000);
        expect(setup.spies.job).toHaveBeenCalledTimes(atRest);
        expect(kind(setup)).toBe('review');
    });

    it('asks nothing after she leaves', async () => {
        const setup = await opened(RECIPE);

        setup.unmount();
        const asked = setup.spies.job.mock.calls.length;
        await pass(20_000);

        expect(setup.spies.job).toHaveBeenCalledTimes(asked);
    });
});

describe('useImportChoice — one press, one request', () => {
    it('sends one request for two presses in one tick', async () => {
        const setup = await opened(ITEM, readyItem());

        await press(setup, (choice) => {
            choice.actions.publish();
            choice.actions.publish();
        });

        expect(setup.spies.publish).toHaveBeenCalledTimes(1);
    });

    it('sends nothing else while Publish runs', async () => {
        const setup = await opened(ITEM, readyItem());
        setup.spies.publish.mockReturnValue(new Promise(() => {}));

        await press(setup, (choice) => {
            choice.actions.publish();
        });
        await press(setup, (choice) => {
            choice.actions.press('keepPrivate');
        });

        expect(setup.spies.keep).not.toHaveBeenCalled();
    });

    it('sends nothing offline, and nothing when the connection is back', async () => {
        const setup = await opened(ITEM, readyItem());
        act(() => {
            onlineManager.setOnline(false);
        });

        await press(setup, (choice) => {
            choice.actions.publish();
        });
        expect(setup.result.current.notice).toEqual({ kind: 'offline' });
        act(() => {
            onlineManager.setOnline(true);
        });
        await pass(60_000);

        expect(setup.spies.publish).not.toHaveBeenCalled();
    });
});

describe('useImportChoice — publishing', () => {
    it('sends what the page shows and lands on done, though the item then reads saved', async () => {
        const setup = await opened(ITEM, readyItem());
        act(() => {
            setup.result.current.actions.edit({ title: 'My soup' });
        });
        setup.state.item = makeItemRead({ stage: 'saved', recipeId: RECIPE_ID, jobState: 'published' });

        await press(setup, (choice) => {
            choice.actions.publish();
        });

        expect(setup.spies.publish.mock.calls).toEqual([
            [
                JOB_ID,
                {
                    title: 'My soup',
                    steps: [{ text: 'Boil it.' }],
                    shownOffer: OFFERS.choice,
                    shownVersion: 'v1',
                },
            ],
        ]);
        expect(setup.result.current.screen).toEqual({ kind: 'done', recipeId: RECIPE_ID, replayed: false });
        expect(setup.host.openRecipe).not.toHaveBeenCalled();
    });

    it('finds a publish whose answer was lost, and reads the recipes again', async () => {
        const setup = await opened(ITEM, readyItem());
        const invalidate = vi.spyOn(setup.queryClient, 'invalidateQueries');
        setup.spies.publish.mockImplementation(() => {
            setup.state.job = makeJob('published');
            setup.state.item = makeItemRead({ stage: 'saved', recipeId: RECIPE_ID, jobState: 'published' });

            return Promise.reject(new ServiceUnreachableError('lost'));
        });

        await press(setup, (choice) => {
            choice.actions.publish();
        });

        expect(setup.result.current.screen).toEqual({ kind: 'done', recipeId: RECIPE_ID, replayed: false });
        expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toContainEqual([
            'recipe-service',
            'recipes',
        ]);
    });

    it('asks the age once, sends the same request again, and then stops asking', async () => {
        const setup = await opened(ITEM, readyItem());
        setup.spies.publish.mockRejectedValue(refused({ code: 'AGE_CONFIRM_NEEDED' }));

        await press(setup, (choice) => {
            choice.actions.publish();
        });
        expect(setup.result.current.ageQuestion).toBe(true);
        await press(setup, (choice) => {
            choice.actions.ageConfirmed();
        });

        expect(setup.spies.publish.mock.calls[1]).toEqual(setup.spies.publish.mock.calls[0]);
        expect(setup.result.current.ageQuestion).toBe(false);
        expect(setup.result.current.notice).toMatchObject({ kind: 'checkUnavailable' });
    });

    it('sends nothing when the offer is no longer one to publish under', async () => {
        const setup = await opened(ITEM, {
            ...readyItem(),
            item: makeItemRead({ jobState: 'ready', offer: OFFERS.deadEnd }),
            full: true,
        });

        await press(setup, (choice) => {
            choice.actions.publish();
        });

        expect(setup.spies.publish).not.toHaveBeenCalled();
        // No version of it can be public any more, so nothing is written again.
        expect(Object.keys(setup.result.current.exits).sort((a, b) => a.localeCompare(b))).toEqual(['back', 'discard']);
    });
});

describe('useImportChoice — starting', () => {
    it('shows writing after a Both start, and Stop cancels and opens the recipe without deleting', async () => {
        const setup = await opened(ITEM);
        setup.spies.start.mockImplementation(() => {
            setup.state.item = makeItemRead({ stage: 'saved', recipeId: RECIPE_ID, jobState: 'writing' });

            return Promise.resolve({ jobId: JOB_ID, state: 'pending' });
        });
        act(() => {
            setup.result.current.actions.select('both');
        });
        await press(setup, (choice) => {
            choice.actions.continueChoice();
        });

        expect(kind(setup)).toBe('writing');
        await press(setup, (choice) => {
            choice.actions.press('stop');
        });

        expect(setup.spies.cancel.mock.calls).toEqual([[JOB_ID]]);
        expect(setup.spies.remove).not.toHaveBeenCalled();
        expect(setup.host.openRecipe.mock.calls).toEqual([[RECIPE_ID]]);
    });

    it('asks her to pick one first', async () => {
        const setup = await opened(ITEM);

        await press(setup, (choice) => {
            choice.actions.continueChoice();
        });

        expect(setup.result.current.notice).toEqual({ kind: 'pickOne' });
        expect(setup.spies.start).not.toHaveBeenCalled();
    });

    it('sends the new offer after the offer changed, and never the old one again', async () => {
        const setup = await opened(ITEM);
        const paid = { kind: 'choice', credit: 'paid' } as const;
        setup.spies.start.mockImplementationOnce(() => {
            setup.state.item = makeItemRead({ offer: paid });

            return Promise.reject(refused({ code: 'OFFER_CHANGED', details: { offer: paid } }));
        });
        act(() => {
            setup.result.current.actions.select('public');
        });
        await press(setup, (choice) => {
            choice.actions.continueChoice();
        });

        expect(setup.result.current.notice).toEqual({ kind: 'offerChanged' });
        expect(setup.result.current.selected).toBeNull();
        act(() => {
            setup.result.current.actions.select('public');
        });
        await press(setup, (choice) => {
            choice.actions.continueChoice();
        });

        expect(setup.spies.start.mock.calls[1]?.[0]).toMatchObject({ request: { shownOffer: paid } });
    });

    it.each([
        ['published', makeJob('published')],
        ['failed', makeJob('failed')],
        ['final', makeJob('failed', 3)],
    ])('starts from "Share a public version" over an old %s job', async (_name, job) => {
        const setup = await opened(RECIPE, { job });
        setup.spies.start.mockImplementation(() => {
            setup.state.job = makeJob('writing');

            return Promise.resolve({ jobId: JOB_ID, state: 'pending' });
        });

        await press(setup, (choice) => {
            choice.actions.share();
        });

        expect(setup.spies.start.mock.calls).toEqual([
            [{ target: 'recipe', recipeId: RECIPE_ID, request: { shownOffer: OFFERS.choice } }],
        ]);
        expect(kind(setup)).toBe('writing');
    });

    it('shows the one way when the offer is not a choice', async () => {
        const setup = await opened({ kind: 'recipe', recipeId: RECIPE_ID });
        setup.spies.offer.mockResolvedValue({ offer: OFFERS.publicExists });

        await press(setup, (choice) => {
            choice.actions.share();
        });

        expect(setup.result.current.screen).toMatchObject({ kind: 'oneWay', offer: OFFERS.publicExists });
        expect(setup.spies.start).not.toHaveBeenCalled();
    });

    it('asks the offer once for each ready version', async () => {
        const setup = await opened(RECIPE, { job: makeJob('ready') });

        await pass(30_000);
        setup.rerender();
        await pass();

        expect(setup.spies.offer).toHaveBeenCalledTimes(1);

        setup.spies.retry.mockImplementation(() => {
            setup.state.job = makeJob('ready', 2);

            return Promise.resolve({ state: 'pending' });
        });
        await press(setup, (choice) => {
            choice.actions.press('retry');
        });
        expect(setup.spies.offer).toHaveBeenCalledTimes(2);
    });
});

describe('useImportChoice — leaving', () => {
    it('announces the discard once the import is gone, and leaves once', async () => {
        const setup = await opened(ITEM, readyItem());
        setup.state.full = true;
        await setup.queryClient.invalidateQueries();
        await pass();
        setup.spies.cancel.mockImplementation(() => {
            setup.spies.item.mockRejectedValue(new NotFoundError());

            return Promise.resolve({ state: 'cancelled' });
        });

        await press(setup, (choice) => {
            choice.actions.press('discard');
        });

        expect(setup.host.announce.mock.calls).toEqual([['discardDone']]);
        expect(setup.host.leave.mock.calls).toEqual([['myRecipes']]);
    });

    it('says nothing when a cancel leaves the import in place', async () => {
        const setup = await opened(ITEM, { ...readyItem(), full: true });

        await press(setup, (choice) => {
            choice.actions.press('discard');
        });

        expect(setup.host.announce).not.toHaveBeenCalled();
        expect(setup.host.leave).not.toHaveBeenCalled();
    });

    it('shows done when the cancel finds the version published', async () => {
        const setup = await opened(ITEM, { ...readyItem(), full: true });
        setup.spies.cancel.mockImplementation(() => {
            setup.state.job = makeJob('published');

            return Promise.resolve({ state: 'published' });
        });

        await press(setup, (choice) => {
            choice.actions.press('discard');
        });

        expect(kind(setup)).toBe('done');
        expect(setup.host.announce).not.toHaveBeenCalled();
    });

    it('never shows the choice when a keep answer is lost', async () => {
        const setup = await opened(ITEM, readyItem());
        const seen: string[] = [];
        setup.spies.keep.mockImplementation(() => {
            setup.state.job = makeJob('cancelled');
            setup.spies.item.mockImplementation(() =>
                after(1000, makeItemRead({ stage: 'saved', recipeId: RECIPE_ID })),
            );

            return Promise.reject(new ServiceUnreachableError('lost'));
        });

        await press(setup, (choice) => {
            choice.actions.press('keepPrivate');
        });

        for (let step = 0; step < 20; step += 1) {
            seen.push(kind(setup));
            await pass(100);
        }

        expect(seen).not.toContain('choice');
        expect(setup.host.openRecipe.mock.calls).toEqual([[RECIPE_ID]]);
    });

    it('never deletes an import of two hundred that is not a paste', async () => {
        const item = makeItemRead({ channel: 'bulk', offer: OFFERS.deadEnd, expectedTotal: 200 });
        const setup = await opened(ITEM, { item });

        await press(setup, (choice) => {
            choice.actions.press('close');
            choice.actions.press('discard');
        });

        expect(kind(setup)).toBe('noChoice');
        expect(setup.spies.remove).not.toHaveBeenCalled();
        expect(setup.spies.cancel).not.toHaveBeenCalled();
    });

    it('closes a dead end by deleting the import, and announces it', async () => {
        const setup = await opened(ITEM, { item: makeItemRead({ offer: OFFERS.deadEnd }), full: true });

        await press(setup, (choice) => {
            choice.actions.press('close');
        });

        expect(setup.spies.remove.mock.calls).toEqual([[IMPORT_ID]]);
        expect(setup.host.announce.mock.calls).toEqual([['deadEndClosed']]);
    });

    it('asks first when Back would drop edits, and calls no route either way', async () => {
        const setup = await opened(ITEM, readyItem());
        act(() => {
            setup.result.current.actions.edit({ title: 'My soup' });
        });

        await press(setup, (choice) => {
            choice.actions.press('back');
        });
        expect(setup.result.current.asking).toBe('back');
        expect(kind(setup)).toBe('review');
        await press(setup, (choice) => {
            choice.actions.confirm();
        });

        expect(kind(setup)).toBe('choice');
        expect(setup.spies.cancel).not.toHaveBeenCalled();
        expect(setup.spies.keep).not.toHaveBeenCalled();
    });

    it('lets her go back while a command runs', async () => {
        const setup = await opened(ITEM, { item: makeItemRead({ jobState: 'writing' }), job: makeJob('writing') });
        setup.spies.cancel.mockReturnValue(new Promise(() => {}));

        await press(setup, (choice) => {
            choice.actions.press('discard');
        });
        await press(setup, (choice) => {
            choice.actions.press('back');
        });

        // The discard is on its way, so nothing says that her version was kept.
        expect(setup.host.announce).not.toHaveBeenCalled();
        expect(setup.host.leave).toHaveBeenCalledWith('previous');

        act(() => {
            onlineManager.setOnline(false);
        });
        await press(setup, (choice) => {
            choice.actions.press('back');
        });
        expect(setup.host.leave).toHaveBeenCalledTimes(2);
    });
});

const paid = { kind: 'choice', credit: 'paid' } as const;

const sentOffer = (setup: Setup, call: number) => setup.spies.publish.mock.calls[call]?.[1].shownOffer;

describe('useImportChoice — a changed offer', () => {
    it('sends the new offer on a saved recipe', async () => {
        const setup = await opened(RECIPE, { job: makeJob('ready') });
        setup.spies.publish.mockImplementationOnce(() => {
            setup.spies.offer.mockResolvedValue({ offer: paid });

            return Promise.reject(refused({ code: 'OFFER_CHANGED', details: { offer: paid } }));
        });

        await press(setup, (choice) => {
            choice.actions.publish();
        });
        await press(setup, (choice) => {
            choice.actions.publish();
        });

        expect(sentOffer(setup, 1)).toEqual(paid);
    });

    it('keeps the page and sends nothing until an unreadable offer is read again', async () => {
        const setup = await opened(ITEM, readyItem());
        setup.spies.publish.mockImplementationOnce(() => {
            setup.spies.item.mockRejectedValue(new ServiceUnreachableError('down'));

            return Promise.reject(refused({ code: 'OFFER_CHANGED', details: { offer: { kind: 'aNewKind' } } }));
        });

        await press(setup, (choice) => {
            choice.actions.publish();
        });
        await press(setup, (choice) => {
            choice.actions.publish();
        });

        expect(kind(setup)).toBe('review');
        expect(setup.spies.publish).toHaveBeenCalledTimes(1);

        setup.spies.item.mockResolvedValue(makeItemRead({ jobState: 'ready', offer: paid }));
        await press(setup, (choice) => {
            choice.actions.reload();
        });
        await press(setup, (choice) => {
            choice.actions.publish();
        });

        expect(sentOffer(setup, 1)).toEqual(paid);
    });
});

describe('useImportChoice — an answer that never came', () => {
    it('reads the recipes again when a later read finds the publish', async () => {
        const setup = await opened(ITEM, readyItem());
        const invalidate = vi.spyOn(setup.queryClient, 'invalidateQueries');
        setup.spies.publish.mockImplementation(() => {
            setup.spies.job.mockRejectedValueOnce(new ServiceUnreachableError('down'));
            setup.state.job = makeJob('published');

            return Promise.reject(new ServiceUnreachableError('lost'));
        });

        await press(setup, (choice) => {
            choice.actions.publish();
        });
        await pass();

        expect(kind(setup)).toBe('done');
        expect(
            invalidate.mock.calls.filter(([filters]) => filters?.queryKey?.join() === 'recipe-service,recipes'),
        ).toHaveLength(1);
    });

    it.each(['lost', 'offline'])('does not announce a discard that got no answer (%s)', async (how) => {
        const setup = await opened(ITEM, { ...readyItem(), full: true });
        setup.spies.cancel.mockImplementation(() => {
            setup.spies.item.mockRejectedValue(new NotFoundError());

            return Promise.reject(new ServiceUnreachableError('lost'));
        });
        act(() => {
            onlineManager.setOnline(how !== 'offline');
        });

        await press(setup, (choice) => {
            choice.actions.press('discard');
        });
        setup.spies.item.mockRejectedValue(new NotFoundError());
        act(() => {
            onlineManager.setOnline(true);
        });
        await press(setup, (choice) => {
            choice.actions.reload();
        });

        expect(kind(setup)).toBe('gone');
        expect(setup.host.announce).not.toHaveBeenCalled();
    });

    it('says that her copy was not saved', async () => {
        const setup = await opened(ITEM);
        setup.host.saveRecipe.mockRejectedValue(new Error('no'));

        await press(setup, (choice) => {
            choice.actions.press('saveCopy');
        });

        expect(setup.result.current.notice).toEqual({ kind: 'saveFailed' });
    });
});

describe('useImportChoice — sharing', () => {
    it('keeps the page when it cannot send', async () => {
        const setup = await opened(RECIPE, { job: makeJob('failed') });
        act(() => {
            onlineManager.setOnline(false);
        });

        await press(setup, (choice) => {
            choice.actions.share();
        });

        expect(kind(setup)).toBe('failed');
    });
});

describe('useImportChoice — what a command names', () => {
    it.each(['keepPrivate', 'retry'] as const)('%s names the job on the page', async (button) => {
        const setup = await opened(ITEM, readyItem());

        await press(setup, (choice) => {
            choice.actions.press(button);
        });

        const spy = button === 'retry' ? setup.spies.retry : setup.spies.keep;
        expect(spy.mock.calls).toEqual([[JOB_ID]]);
    });

    it.each([
        ['an item', ITEM, readyItem()],
        ['a saved recipe', RECIPE, { job: makeJob('ready') }],
    ])('sends the answered offer of %s, though it cannot be read again', async (_name, entry, world) => {
        const setup = await opened(entry, world);
        setup.spies.publish.mockImplementationOnce(() => {
            setup.spies.item.mockRejectedValue(new ServiceUnreachableError('down'));
            setup.spies.offer.mockRejectedValue(new ServiceUnreachableError('down'));

            return Promise.reject(refused({ code: 'OFFER_CHANGED', details: { offer: paid } }));
        });

        await press(setup, (choice) => {
            choice.actions.publish();
        });
        await press(setup, (choice) => {
            choice.actions.publish();
        });

        expect(sentOffer(setup, 1)).toEqual(paid);
    });
});

describe('useImportChoice — a first read that fails', () => {
    const failing = async (entry: ImportChoiceEntry, read: 'item' | 'job', how: 'offline' | 'a 500') => {
        act(() => {
            onlineManager.setOnline(how !== 'offline');
        });

        return opened(entry, { failing: read });
    };

    it.each(['offline', 'a 500'] as const)('says that the item did not load (%s)', async (how) => {
        expect(kind(await failing(ITEM, 'item', how))).toBe('notLoaded');
    });

    it.each(['offline', 'a 500'] as const)('says that the version did not load (%s)', async (how) => {
        expect(kind(await failing(RECIPE, 'job', how))).toBe('notLoaded');
    });

    it('says that sharing failed when the offer cannot be read', async () => {
        const setup = await opened({ kind: 'recipe', recipeId: RECIPE_ID });
        setup.spies.offer.mockRejectedValue(new ServiceUnreachableError('down'));

        await press(setup, (choice) => {
            choice.actions.share();
        });

        expect(setup.result.current.notice).toEqual({ kind: 'laterFailed' });
        expect(setup.spies.start).not.toHaveBeenCalled();
    });
});

/** A saved recipe whose job is at rest for good, shared again. */
async function sharedOverFinal(refusal: object): Promise<Setup> {
    const setup = await opened(RECIPE, { job: makeJob('failed', 3) });
    setup.spies.start.mockRejectedValue(refused(refusal));
    await press(setup, (choice) => {
        choice.actions.share();
    });

    return setup;
}

describe('useImportChoice — a refusal after a press', () => {
    it('stops without a cancel when a Start finds every attempt used', async () => {
        const setup = await sharedOverFinal({ code: 'ATTEMPTS_USED' });

        await press(setup, (choice) => {
            choice.actions.press('stop');
        });

        expect(setup.spies.cancel).not.toHaveBeenCalled();
        expect(setup.host.openRecipe.mock.calls).toEqual([[RECIPE_ID]]);
    });

    it('shows the public version that exists after a Publish on an item', async () => {
        const setup = await opened(ITEM, readyItem());
        setup.spies.publish.mockRejectedValue(refused({ code: 'PUBLIC_VERSION_EXISTS', details: { recipeId: null } }));

        await press(setup, (choice) => {
            choice.actions.publish();
        });

        expect(setup.result.current.screen).toMatchObject({ kind: 'oneWay', offer: { kind: 'publicExists' } });
    });

    it.each([
        ['the new offer', OFFERS.publicExists],
        ['a word the app does not know', { kind: 'aNewKind' }],
    ])('shows the page of a changed offer after share, answered with %s', async (_name, answered) => {
        const setup = await opened(RECIPE, { job: makeJob('failed', 3) });
        setup.spies.start.mockImplementationOnce(() => {
            setup.spies.offer.mockResolvedValue({ offer: OFFERS.publicExists });

            return Promise.reject(refused({ code: 'OFFER_CHANGED', details: { offer: answered } }));
        });

        await press(setup, (choice) => {
            choice.actions.share();
        });

        expect(setup.result.current.screen).toMatchObject({ kind: 'oneWay', offer: { kind: 'publicExists' } });
    });

    it('asks the age again after "Not now"', async () => {
        const setup = await opened(ITEM, readyItem());
        setup.spies.publish.mockRejectedValue(refused({ code: 'AGE_CONFIRM_NEEDED' }));

        await press(setup, (choice) => {
            choice.actions.publish();
        });
        await press(setup, (choice) => {
            choice.actions.ageDismissed();
        });
        await press(setup, (choice) => {
            choice.actions.publish();
        });

        expect(setup.result.current.ageQuestion).toBe(true);
    });
});

describe('useImportChoice — what is not yet known', () => {
    it.each(['never answered', 'failed'])('never offers the discard while the places read %s', async (how) => {
        const broken = how === 'failed' ? { failing: 'slots' as const } : { hanging: 'slots' as const };
        const setup = await opened(ITEM, { ...readyItem(), ...broken });

        expect(Object.keys(setup.result.current.exits).sort((a, b) => a.localeCompare(b))).toEqual(
            how === 'failed' ? ['back', 'keepPrivate', 'retry'] : ['back', 'retry'],
        );

        setup.spies.slots.mockResolvedValue({ kind: 'limited', used: 0, limit: 3 });
        act(() => {
            void setup.queryClient.resetQueries();
        });
        await pass();

        expect(setup.result.current.exits.keepPrivate).toBeDefined();
    });

    it('says that a version’s offer did not load, and publishes once it does', async () => {
        const setup = setUp(RECIPE, { job: makeJob('ready') });
        setup.spies.offer.mockRejectedValue(new ServiceUnreachableError('down'));
        await pass();

        expect(kind(setup)).toBe('notLoaded');

        setup.spies.offer.mockResolvedValue({ offer: OFFERS.choice });
        await press(setup, (choice) => {
            choice.actions.reload();
        });
        await press(setup, (choice) => {
            choice.actions.publish();
        });

        expect(setup.spies.publish).toHaveBeenCalledTimes(1);
    });
});

describe('useImportChoice — a command that fails or hangs', () => {
    it('says that a Start after share was not sent', async () => {
        const setup = await opened(RECIPE, { job: makeJob('failed') });
        setup.spies.start.mockRejectedValue(new ServiceUnreachableError('lost'));

        await press(setup, (choice) => {
            choice.actions.share();
        });

        expect(kind(setup)).toBe('idle');
        expect(setup.result.current.notice).toMatchObject({ kind: 'notSent' });
    });

    it.each(['unreachable', 'offline'])('leaves for her recipe when Stop fails (%s)', async (how) => {
        const setup = await opened(RECIPE);
        setup.spies.cancel.mockRejectedValue(new ServiceUnreachableError('lost'));
        act(() => {
            onlineManager.setOnline(how !== 'offline');
        });

        await press(setup, (choice) => {
            choice.actions.press('stop');
        });
        act(() => {
            onlineManager.setOnline(true);
        });
        await pass(60_000);

        expect(setup.host.openRecipe.mock.calls).toEqual([[RECIPE_ID]]);
        expect(setup.spies.cancel).toHaveBeenCalledTimes(how === 'offline' ? 0 : 1);
    });

    it('is busy while a command of an earlier visit hangs', async () => {
        const first = await opened(ITEM, readyItem());
        first.spies.keep.mockReturnValue(new Promise(() => {}));
        await press(first, (choice) => {
            choice.actions.press('keepPrivate');
        });
        first.unmount();

        const second = await opened(ITEM, { ...readyItem(), queryClient: first.queryClient });

        expect(second.result.current.busy).toBe(true);
    });
});

/** The app's read defaults: the first attempt fires, and a retry waits for a connection. */
const appCache = () =>
    new QueryClient({ defaultOptions: { queries: { networkMode: 'offlineFirst', retry: 1, retryDelay: 1 } } });

const NEXT_JOB = '00000000-0000-4000-8000-0000000000d4';
const THIRD_JOB = '00000000-0000-4000-8000-0000000000e5';

const startForEveryone = async (setup: Setup) => {
    act(() => {
        setup.result.current.actions.select('public');
    });
    await press(setup, (choice) => {
        choice.actions.continueChoice();
    });
};

const editTitle = (setup: Setup, title: string) => {
    act(() => {
        setup.result.current.actions.edit({ title });
    });
};

const edits = (setup: Setup) => {
    const { screen } = setup.result.current;

    return screen.kind === 'review' ? screen.edits?.title : undefined;
};

describe('useImportChoice — her edits', () => {
    it('stand when a confirmed rewrite cannot be sent', async () => {
        const setup = await opened(ITEM, readyItem());
        editTitle(setup, 'My soup');
        await press(setup, (choice) => {
            choice.actions.press('retry');
        });
        act(() => {
            onlineManager.setOnline(false);
        });

        await press(setup, (choice) => {
            choice.actions.confirm();
        });

        expect(setup.result.current.asking).toBeNull();
        expect(edits(setup)).toBe('My soup');
    });

    it('stand when keeping finds the private places full', async () => {
        const setup = await opened(ITEM, readyItem());
        setup.spies.keep.mockRejectedValue(new PrivateSlotsFullError(3, 3));
        editTitle(setup, 'My soup');
        await press(setup, (choice) => {
            choice.actions.press('keepPrivate');
        });

        await press(setup, (choice) => {
            choice.actions.confirm();
        });

        expect(edits(setup)).toBe('My soup');
    });

    it('are not sent with a blank title', async () => {
        const setup = await opened(ITEM, readyItem());
        editTitle(setup, '  ');

        await press(setup, (choice) => {
            choice.actions.publish();
        });

        expect(setup.spies.publish).not.toHaveBeenCalled();
        expect(setup.result.current.notice).toEqual({ kind: 'titleRequired' });
    });
});

describe('useImportChoice — a private food is refused', () => {
    const lines = [{ foodId: 'food-1', sortOrder: 1 }];

    it('says so at Start and keeps her choice, sending once', async () => {
        const setup = await opened(ITEM, { queryClient: appCache() });
        setup.spies.start.mockRejectedValue(new PrivateFoodsOnPublicRecipeError(lines));
        act(() => {
            setup.result.current.actions.select('public');
        });

        await press(setup, (choice) => {
            choice.actions.continueChoice();
        });

        expect(kind(setup)).toBe('choice');
        expect(setup.result.current.selected).toBe('public');
        expect(setup.result.current.notice).toEqual({ kind: 'privateFoods', lines });
        expect(setup.spies.start).toHaveBeenCalledTimes(1);
    });

    it('says so at Publish and keeps her edits, without reading the job again', async () => {
        const setup = await opened(ITEM, { ...readyItem(), queryClient: appCache() });
        editTitle(setup, 'My soup');
        setup.spies.publish.mockRejectedValue(new PrivateFoodsOnPublicRecipeError(lines));
        const reads = setup.spies.job.mock.calls.length;

        await press(setup, (choice) => {
            choice.actions.publish();
        });

        expect(kind(setup)).toBe('review');
        expect(edits(setup)).toBe('My soup');
        expect(setup.result.current.notice).toMatchObject({ kind: 'privateFoods', lines });
        expect(setup.spies.job).toHaveBeenCalledTimes(reads);
        expect(setup.spies.publish).toHaveBeenCalledTimes(1);
    });

    it('drops the notice when its window is closed', async () => {
        const setup = await opened(ITEM, { ...readyItem(), queryClient: appCache() });
        setup.spies.publish.mockRejectedValue(new PrivateFoodsOnPublicRecipeError(lines));
        await press(setup, (choice) => {
            choice.actions.publish();
        });

        act(() => {
            setup.result.current.actions.dismissNotice();
        });

        expect(setup.result.current.notice).toBeNull();
        expect(kind(setup)).toBe('review');
    });
});

describe('useImportChoice — a Start refused after "Share a public version"', () => {
    const lines = [{ foodId: 'food-1', sortOrder: 1 }];

    it('rests once its window is closed, and does not wait for a Start that is over', async () => {
        const setup = await opened(RECIPE, { job: makeJob('failed'), queryClient: appCache() });
        setup.spies.start.mockRejectedValue(new PrivateFoodsOnPublicRecipeError(lines));

        await press(setup, (choice) => {
            choice.actions.share();
        });

        expect(kind(setup)).toBe('idle');
        expect(setup.result.current.notice).toEqual({ kind: 'privateFoods', lines });

        act(() => {
            setup.result.current.actions.dismissNotice();
        });
        await pass(60_000);

        expect(kind(setup)).toBe('idle');
        expect(setup.spies.start).toHaveBeenCalledTimes(1);
    });

    it('waits while the Start is still under way', async () => {
        const setup = await opened(RECIPE, { job: makeJob('failed'), queryClient: appCache() });
        setup.spies.start.mockReturnValue(new Promise(() => undefined));

        await press(setup, (choice) => {
            choice.actions.share();
        });

        expect(kind(setup)).toBe('loading');
    });
});

describe('useImportChoice — after a command', () => {
    it('says nothing of a Start that went through though its answer was lost', async () => {
        const setup = await opened(ITEM, { queryClient: appCache() });
        setup.spies.start.mockImplementation(() => {
            setup.state.item = makeItemRead({ jobState: 'writing' });

            return Promise.reject(new ServiceUnreachableError('lost'));
        });
        act(() => {
            setup.result.current.actions.select('public');
        });

        await press(setup, (choice) => {
            choice.actions.continueChoice();
        });

        expect(kind(setup)).toBe('writing');
        expect(setup.result.current.notice).toBeNull();
    });

    it('frees the gate though the reads after a lost publish cannot run', async () => {
        const setup = await opened(ITEM, { ...readyItem(), queryClient: appCache() });
        setup.spies.publish.mockImplementation(() => {
            onlineManager.setOnline(false);
            setup.spies.job.mockRejectedValue(new ServiceUnreachableError('down'));
            setup.spies.item.mockRejectedValue(new ServiceUnreachableError('down'));

            return Promise.reject(new ServiceUnreachableError('lost'));
        });

        await press(setup, (choice) => {
            choice.actions.publish();
        });

        expect(setup.result.current.busy).toBe(false);
        expect(setup.result.current.notice).toMatchObject({ kind: 'publishNoAnswer' });
    });

    it('finds a lost publish though the app takes a fresh read as current', async () => {
        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
        const setup = await opened(ITEM, { ...readyItem(), queryClient });
        setup.spies.publish.mockImplementation(() => {
            setup.state.job = makeJob('published');
            setup.state.item = makeItemRead({ stage: 'saved', recipeId: RECIPE_ID, jobState: 'published' });

            return Promise.reject(new ServiceUnreachableError('lost'));
        });

        await press(setup, (choice) => {
            choice.actions.publish();
        });

        expect(kind(setup)).toBe('done');
    });

    it('is gone at once when a lost discard finds nothing left to read', async () => {
        const setup = await opened(ITEM, { ...readyItem(), full: true });
        setup.spies.cancel.mockImplementation(() => {
            setup.spies.job.mockRejectedValue(new NotFoundError('gone'));
            setup.spies.item.mockRejectedValue(new NotFoundError('gone'));

            return Promise.reject(new ServiceUnreachableError('lost'));
        });

        await press(setup, (choice) => {
            choice.actions.press('discard');
        });

        expect(setup.result.current.screen).toEqual({ kind: 'gone', announce: null });
        expect(setup.host.announce).not.toHaveBeenCalled();
    });

    it('finds the published version once the connection is back', async () => {
        const setup = await opened(ITEM, { ...readyItem(), queryClient: appCache() });
        setup.spies.publish.mockImplementation(() => {
            onlineManager.setOnline(false);
            setup.spies.job.mockRejectedValue(new ServiceUnreachableError('down'));
            setup.spies.item.mockRejectedValue(new ServiceUnreachableError('down'));

            return Promise.reject(new ServiceUnreachableError('lost'));
        });
        await press(setup, (choice) => {
            choice.actions.publish();
        });

        setup.spies.job.mockResolvedValue(makeJob('published'));
        setup.spies.item.mockResolvedValue(
            makeItemRead({ stage: 'saved', recipeId: RECIPE_ID, jobState: 'published' }),
        );
        await act(() => {
            onlineManager.setOnline(true);

            return vi.advanceTimersByTimeAsync(5000);
        });

        expect(kind(setup)).toBe('done');
    });

    it('follows the job a lost second Start made', async () => {
        const setup = await opened(ITEM);

        await startForEveryone(setup);
        setup.state.job = makeJob('ready');
        await pass(5000);
        await press(setup, (choice) => {
            choice.actions.press('back');
        });
        setup.spies.start.mockImplementation(() => {
            const next = makeItemRead({ jobState: 'writing' });
            setup.state.item = {
                ...next,
                item: { ...next.item, publicVersionJob: { jobId: NEXT_JOB, state: 'writing' } },
            };
            setup.spies.job.mockImplementation((jobId) =>
                Promise.resolve(makeJob(jobId === NEXT_JOB ? 'writing' : 'cancelled')),
            );

            return Promise.reject(new ServiceUnreachableError('lost'));
        });

        await startForEveryone(setup);

        expect(kind(setup)).toBe('writing');

        setup.spies.job.mockImplementation(() => Promise.resolve(makeJob('ready')));
        await pass(5000);

        expect(kind(setup)).toBe('review');
    });

    it('follows the item job when the started job was cancelled before this visit started it', async () => {
        const named = (state: 'writing' | 'cancelled') => {
            const read = makeItemRead({ jobState: state });

            return { ...read, item: { ...read.item, publicVersionJob: { jobId: THIRD_JOB, state } } };
        };

        const setup = await opened(ITEM, { item: named('cancelled'), job: makeJob('cancelled') });
        setup.queryClient.setQueryData(recipeServiceKeys.publicVersionJob(NEXT_JOB), makeJob('cancelled'));
        setup.spies.start.mockResolvedValue({ jobId: NEXT_JOB, state: 'pending' });

        await startForEveryone(setup);

        // Another device takes the item's job up again: the item names the same job, now writing.
        setup.state.item = named('writing');
        setup.spies.job.mockImplementation((jobId) =>
            Promise.resolve(makeJob(jobId === THIRD_JOB ? 'writing' : 'cancelled')),
        );
        const askedStarted = () => setup.spies.job.mock.calls.filter(([jobId]) => jobId === NEXT_JOB).length;
        const before = askedStarted();
        await act(() => setup.queryClient.invalidateQueries({ queryKey: recipeServiceKeys.imports }));
        await act(() =>
            setup.queryClient.invalidateQueries({ queryKey: recipeServiceKeys.publicVersionJob(THIRD_JOB) }),
        );
        await pass(20000);

        expect(setup.result.current.screen).toMatchObject({ kind: 'writing', version: { jobId: THIRD_JOB } });
        expect(askedStarted()).toBe(before);
    });

    it('stays on the choice, with "not sent", when a second Start did not go through', async () => {
        const setup = await opened(ITEM);

        await startForEveryone(setup);
        setup.state.job = makeJob('ready');
        setup.state.item = makeItemRead({ jobState: 'ready' });
        await pass(5000);
        await press(setup, (choice) => {
            choice.actions.press('back');
        });
        setup.spies.start.mockRejectedValue(new ServiceUnreachableError('lost'));

        await startForEveryone(setup);

        expect(kind(setup)).toBe('choice');
        expect(setup.result.current.notice).toMatchObject({ kind: 'notSent' });
    });

    it('reads the item again when a poll finds the job cancelled', async () => {
        const setup = await opened(ITEM, { item: makeItemRead({ jobState: 'writing' }) });
        const reads = setup.spies.item.mock.calls.length;

        setup.state.job = makeJob('cancelled');
        await pass(4100);

        expect(setup.spies.item.mock.calls.length).toBeGreaterThan(reads);
        expect(kind(setup)).toBe('loading');
    });

    it('reads the item again after "Save my copy", and opens the recipe', async () => {
        const setup = await opened(ITEM);
        setup.host.saveRecipe.mockImplementation(() => {
            setup.state.item = makeItemRead({ stage: 'saved', recipeId: RECIPE_ID });

            return Promise.resolve();
        });

        await press(setup, (choice) => {
            choice.actions.press('saveCopy');
        });

        expect(setup.host.openRecipe.mock.calls).toEqual([[RECIPE_ID]]);
    });

    it('ends an old published job with "Done"', async () => {
        const setup = await opened(RECIPE, { job: makeJob('published') });
        // The service answers a cancel of that job with "published", which would keep her on the page.
        setup.spies.cancel.mockResolvedValue({ state: 'published' });
        setup.spies.offer.mockResolvedValue({ offer: OFFERS.publicExists });
        await press(setup, (choice) => {
            choice.actions.share();
        });

        await press(setup, (choice) => {
            choice.actions.press('done');
        });

        expect(setup.host.openRecipe.mock.calls).toEqual([[RECIPE_ID]]);
    });
});
