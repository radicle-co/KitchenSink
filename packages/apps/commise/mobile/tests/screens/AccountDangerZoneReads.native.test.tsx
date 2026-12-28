// @vitest-environment jsdom
/**
 * The erase dialog waits for the whole recipe list, on the phone. The real read, pager, flow and dialog run under the
 * app's own query client; only the recipe service client is a double. Each case names the fault that turns it red.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { focusManager, onlineManager, QueryClientProvider } from '@tanstack/react-query';

import { createAppQueryClient } from '@commise/query';
import { render } from '@commise/ui/testing/tamagui';
import { RecipeStatus, RecipeVisibility, type Recipe } from '@kitchensink/recipe-core';
import { makeRecipe } from '@kitchensink/recipe-core/testing';
import { ForbiddenError, recipeServiceKeys } from '@kitchensink/recipe-service-client';
import { RecipeServiceProvider } from '@kitchensink/recipe-service-client/hooks';
import { createFakeRecipeServiceClient, makePaginatedResponse } from '@kitchensink/recipe-service-client/testing';

vi.mock('@clerk/expo', () => ({
    useClerk: () => ({ loaded: true, status: 'ready', session: null }),
    useAuth: () => ({ signOut: vi.fn(() => Promise.resolve(undefined)), userId: 'user_cook' }),
}));
vi.mock('../../src/hooks/useSignOutAndVerify.js', () => ({
    useSignOutAndVerify: () => ({ signOutAndVerify: vi.fn(() => Promise.resolve(undefined)) }),
}));
vi.mock('../../src/storage/storeReviewRecord.js', () => ({
    nativeStoreReviewRecord: { clear: vi.fn(() => Promise.resolve(undefined)) },
}));
vi.mock('../../src/hooks/useProfileServiceClient.js', () => ({
    useProfileServiceClient: () => ({ eraseMe: () => Promise.resolve(undefined) }),
}));

const { AccountDangerZone } = await import('../../src/components/account/AccountDangerZone.js');

const PHRASE = 'ERASE MY DATA';
const WAIT = 'You can erase your data once your recipes have loaded.';
const FAILED = /couldn’t load your recipes/i;

const owned = (id: string, over: Partial<Recipe> = {}): Recipe =>
    makeRecipe({
        id,
        title: `Recipe ${id}`,
        visibility: RecipeVisibility.PRIVATE,
        status: RecipeStatus.PUBLISHED,
        ...over,
    });
const X = owned('X');
const W = owned('W');
const NEW = owned('NEW');
const FOOD = owned('food', { holdsPrivateFood: true });

const pageOf = (data: Recipe[], page = 1, hasMore = false, total = data.length) =>
    makePaginatedResponse(data, { page, pageSize: 100, hasMore, total });
type Page = ReturnType<typeof pageOf>;

/** The query client tells React on a later timer, so a screen read before it could not show a wrong answer. */
const afterTimers = (): Promise<void> => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));

/** An answer the case gives later. */
function held(): { answer: Promise<Page>; give: (page: Page) => Promise<void> } {
    const { promise: answer, resolve } = Promise.withResolvers<Page>();

    return {
        answer,
        give: async (page) => {
            resolve(page);
            await afterTimers();
        },
    };
}

/** A refusal the app's client does not try again. */
const refused = (): Promise<never> => Promise.reject(new ForbiddenError());

function setup() {
    const client = createFakeRecipeServiceClient();
    const list = vi.spyOn(client, 'listRecipes');
    const erase = vi.spyOn(client, 'requestAccountErasure').mockReturnValue(new Promise(() => undefined));
    vi.spyOn(client, 'emitAnalyticsEvents').mockReturnValue(new Promise(() => undefined));
    const queryClient = createAppQueryClient('browser');

    render(
        <QueryClientProvider client={queryClient}>
            <RecipeServiceProvider client={client}>
                <AccountDangerZone />
            </RecipeServiceProvider>
        </QueryClientProvider>,
    );

    return { list, erase, queryClient };
}

const open = (): void => {
    fireEvent.click(screen.getByRole('button', { name: 'Erase my data' }));
};

/** The dialog's confirm: the last control of that name, after the row that opened the dialog. */
const confirm = (): HTMLElement => {
    const button = screen.getAllByRole('button', { name: 'Erase my data', hidden: true }).at(-1);

    if (button === undefined) {
        throw new Error('no confirm button');
    }

    return button;
};

const blocked = (): boolean => confirm().hasAttribute('disabled') || confirm().getAttribute('aria-disabled') === 'true';

const typePhrase = (): void => {
    fireEvent.change(screen.getByLabelText('Confirmation phrase'), { target: { value: PHRASE } });
};

const box = (id: string): HTMLElement | null => screen.queryByRole('checkbox', { name: `Recipe ${id}` });

const ticked = (id: string): boolean => {
    const element = box(id);

    return element instanceof HTMLInputElement ? element.checked : element?.getAttribute('aria-checked') === 'true';
};

const tick = (id: string): void => {
    const element = box(id);

    if (element === null) {
        throw new Error(`no checkbox for ${id}`);
    }

    fireEvent.click(element);
};

const waiting = (): boolean => screen.queryByText(WAIT, { selector: '[role="status"], [aria-live]' }) !== null;

const sentIds = async (erase: ReturnType<typeof setup>['erase']): Promise<readonly string[] | undefined> => {
    fireEvent.click(confirm());
    await vi.waitFor(() => {
        expect(erase).toHaveBeenCalledTimes(1);
    });

    return erase.mock.calls.at(0)?.[0].publishRecipeIds;
};

const reread = async (queryClient: ReturnType<typeof setup>['queryClient']): Promise<void> => {
    await act(() => {
        void queryClient.invalidateQueries({ queryKey: recipeServiceKeys.recipeLists });

        return Promise.resolve();
    });
    await afterTimers();
};

const listQuery = (queryClient: ReturnType<typeof setup>['queryClient']) =>
    queryClient.getQueryCache().find({ queryKey: recipeServiceKeys.recipeListInfinite({ pageSize: 100 }) });
const pageCalls = (list: ReturnType<typeof setup>['list'], page: number): number =>
    list.mock.calls.filter(([params]) => params?.page === page).length;

beforeEach(() => {
    onlineManager.setOnline(true);
});

afterEach(() => {
    cleanup();
    onlineManager.setOnline(true);
    focusManager.setFocused();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('the erase dialog — the first read', () => {
    it('AE1, AE2: waits for the last page, sends nothing, keeps the phrase, then works', async () => {
        const last = held();
        const { list, erase } = setup();
        list.mockResolvedValueOnce(pageOf([X, FOOD], 1, true, 4))
            .mockResolvedValueOnce(pageOf([W], 2, true, 4))
            .mockReturnValueOnce(last.answer);
        open();
        typePhrase();
        await screen.findByText('3 of 4');

        fireEvent.click(confirm());

        expect(blocked()).toBe(true);
        expect(waiting()).toBe(true);
        expect(box('X')).toBeNull();
        expect(screen.queryByText('These will be deleted')).toBeNull();
        expect(erase).not.toHaveBeenCalled();

        await last.give(pageOf([NEW], 3, false, 4));

        await vi.waitFor(() => {
            expect(blocked()).toBe(false);
        });
        expect(waiting()).toBe(false);
        expect(screen.getByLabelText<HTMLInputElement>('Confirmation phrase').value).toBe(PHRASE);
        expect(box('X')).not.toBeNull();
    });

    it('AE3: a failed first page says so, and the press sends no recipe', async () => {
        const { list, erase } = setup();
        list.mockImplementation(refused);
        open();
        typePhrase();
        await screen.findAllByText(FAILED);

        expect(await sentIds(erase)).toEqual([]);
    });

    it('AE3: an error the client tries again waits between the tries, and fails after the last', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        // The retry delay is jittered: the longest one keeps the first retry after the first look.
        vi.spyOn(Math, 'random').mockReturnValue(0.999);
        const { list } = setup();
        list.mockRejectedValue(new Error('server down'));
        open();
        typePhrase();
        await act(() => vi.advanceTimersByTimeAsync(100));

        expect(list).toHaveBeenCalledTimes(1);
        expect(blocked()).toBe(true);
        expect(screen.queryByText(FAILED)).toBeNull();

        await act(() => vi.advanceTimersByTimeAsync(60_000));

        expect(list).toHaveBeenCalledTimes(3);
        expect(screen.getAllByText(FAILED)).not.toHaveLength(0);
        expect(blocked()).toBe(false);
    });

    it('AE3: a failed second page draws no part of either list', async () => {
        const { list, erase } = setup();
        list.mockResolvedValueOnce(pageOf([X, FOOD], 1, true, 3)).mockImplementation(refused);
        open();
        typePhrase();
        await screen.findAllByText(FAILED);

        expect(box('X')).toBeNull();
        expect(screen.queryByText('These will be deleted')).toBeNull();
        expect(await sentIds(erase)).toEqual([]);
    });

    it('AE4: without a connection the read pauses and the button waits, then works', async () => {
        const { list, queryClient } = setup();
        list.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(pageOf([X]));
        onlineManager.setOnline(false);
        open();
        typePhrase();
        await vi.waitFor(
            () => {
                expect(listQuery(queryClient)?.state.fetchStatus).toBe('paused');
            },
            { timeout: 5000 },
        );

        expect(blocked()).toBe(true);
        expect(waiting()).toBe(true);
        expect(screen.queryByText(/no private recipes/i)).toBeNull();

        await act(() => {
            onlineManager.setOnline(true);

            return Promise.resolve();
        });

        await vi.waitFor(
            () => {
                expect(blocked()).toBe(false);
            },
            { timeout: 5000 },
        );
        expect(box('X')).not.toBeNull();
    });

    it('a page that pauses without a connection is asked for once, and read when it is back', async () => {
        const { list, queryClient } = setup();
        list.mockResolvedValueOnce(pageOf([X], 1, true, 2))
            .mockImplementationOnce(() => {
                onlineManager.setOnline(false);

                return Promise.reject(new Error('lost'));
            })
            .mockResolvedValue(pageOf([W], 2, false, 2));
        open();
        typePhrase();
        await vi.waitFor(
            () => {
                expect(listQuery(queryClient)?.state.fetchStatus).toBe('paused');
            },
            { timeout: 5000 },
        );
        await afterTimers();

        expect(pageCalls(list, 2)).toBe(1);
        expect(blocked()).toBe(true);

        await act(() => {
            onlineManager.setOnline(true);

            return Promise.resolve();
        });

        await vi.waitFor(
            () => {
                expect(blocked()).toBe(false);
            },
            { timeout: 5000 },
        );
        expect(box('W')).not.toBeNull();
    });

    it('AE5: a cook with no recipe reads the empty text, and the button works', async () => {
        const { list } = setup();
        list.mockResolvedValue(pageOf([]));
        open();
        typePhrase();
        await screen.findByText(/no private recipes to publish/i);

        expect(blocked()).toBe(false);
    });

    it('a recipe on two pages is one row and one id', async () => {
        const { list, erase } = setup();
        list.mockResolvedValueOnce(pageOf([X, W], 1, true, 3)).mockResolvedValueOnce(pageOf([W], 2, false, 3));
        open();
        typePhrase();
        await vi.waitFor(() => {
            expect(box('W')).not.toBeNull();
        });
        tick('W');

        expect(screen.getAllByRole('checkbox')).toHaveLength(2);
        expect(await sentIds(erase)).toEqual(['W']);
    });
});

describe('the erase dialog — a re-read while it stays open', () => {
    it('AE16: a failed re-read keeps the list, the deleted list and the tick', async () => {
        const { list, erase, queryClient } = setup();
        const hidden = owned('hidden', { visibility: RecipeVisibility.PUBLIC, hiddenReason: 'moderation' });
        list.mockResolvedValueOnce(pageOf([X, FOOD, hidden])).mockImplementation(refused);
        open();
        typePhrase();
        await vi.waitFor(() => {
            expect(box('X')).not.toBeNull();
        });
        tick('X');

        await reread(queryClient);
        await vi.waitFor(() => {
            expect(listQuery(queryClient)?.state.status).toBe('error');
        });

        expect(ticked('X')).toBe(true);
        expect(screen.getByText('These will be deleted')).toBeTruthy();
        expect(screen.getByText('Recipe hidden')).toBeTruthy();
        expect(box('hidden')).toBeNull();
        expect(screen.queryByText(FAILED)).toBeNull();
        expect(await sentIds(erase)).toEqual(['X']);
    });

    it('AE16: the same when the second of two pages fails to be read again', async () => {
        const { list, erase, queryClient } = setup();
        list.mockResolvedValueOnce(pageOf([X], 1, true, 2))
            .mockResolvedValueOnce(pageOf([W], 2, false, 2))
            .mockResolvedValueOnce(pageOf([X], 1, true, 2))
            .mockImplementation(refused);
        open();
        typePhrase();
        await vi.waitFor(() => {
            expect(box('W')).not.toBeNull();
        });
        tick('W');

        await reread(queryClient);
        await vi.waitFor(() => {
            expect(listQuery(queryClient)?.state.status).toBe('error');
        });

        expect(screen.queryByText(FAILED)).toBeNull();
        expect(await sentIds(erase)).toEqual(['W']);
    });

    it('E8: the button works while a re-read runs', async () => {
        const { list, queryClient } = setup();
        list.mockResolvedValueOnce(pageOf([X])).mockReturnValue(held().answer);
        open();
        typePhrase();
        await vi.waitFor(() => {
            expect(box('X')).not.toBeNull();
        });

        await reread(queryClient);

        expect(listQuery(queryClient)?.state.fetchStatus).toBe('fetching');
        expect(blocked()).toBe(false);
    });

    it('a list that grows and fails sends no tick, and asks for nothing more', async () => {
        const { list, erase, queryClient } = setup();
        list.mockResolvedValueOnce(pageOf([X, W]))
            .mockResolvedValueOnce(pageOf([NEW, X], 1, true, 3))
            .mockImplementation(refused);
        open();
        typePhrase();
        await vi.waitFor(() => {
            expect(box('W')).not.toBeNull();
        });
        tick('X');
        tick('W');

        await reread(queryClient);
        await screen.findAllByText(FAILED);
        await afterTimers();

        // The first list, the re-read's first page, and the second page that failed.
        expect(list).toHaveBeenCalledTimes(3);
        expect(box('X')).toBeNull();
        expect(await sentIds(erase)).toEqual([]);
    });

    it('E9: after that failure a running re-read makes the button wait, and then both ticks are sent', async () => {
        const again = held();
        const { list, erase, queryClient } = setup();
        list.mockResolvedValueOnce(pageOf([X, W]))
            .mockResolvedValueOnce(pageOf([NEW, X], 1, true, 3))
            .mockImplementationOnce(refused)
            .mockReturnValueOnce(again.answer)
            .mockResolvedValue(pageOf([W], 2, false, 3));
        open();
        typePhrase();
        await vi.waitFor(() => {
            expect(box('W')).not.toBeNull();
        });
        tick('X');
        tick('W');
        await reread(queryClient);
        await screen.findAllByText(FAILED);

        await act(() => {
            focusManager.setFocused(false);
            focusManager.setFocused(true);

            return Promise.resolve();
        });
        await afterTimers();

        expect(listQuery(queryClient)?.state.status).toBe('error');
        expect(listQuery(queryClient)?.state.fetchStatus).toBe('fetching');
        expect(blocked()).toBe(true);
        expect(waiting()).toBe(true);

        await again.give(pageOf([NEW, X], 1, true, 3));

        await vi.waitFor(() => {
            expect(blocked()).toBe(false);
        });
        expect(ticked('X')).toBe(true);
        expect(ticked('W')).toBe(true);
        const ids = await sentIds(erase);
        expect(ids).toHaveLength(2);
        expect(ids).toEqual(expect.arrayContaining(['W', 'X']));
    });
});

describe('the erase dialog — each opening reads anew', () => {
    const close = async (): Promise<void> => {
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        await afterTimers();
    };

    it('L1-1: a second opening waits for its own read, which lists the new recipe', async () => {
        const second = held();
        const { list, queryClient } = setup();
        list.mockResolvedValueOnce(pageOf([X])).mockReturnValueOnce(second.answer);
        open();
        await vi.waitFor(() => {
            expect(box('X')).not.toBeNull();
        });
        await close();
        await reread(queryClient);

        open();
        typePhrase();

        expect(blocked()).toBe(true);
        expect(box('X')).toBeNull();

        await second.give(pageOf([NEW, X]));
        await vi.waitFor(() => {
            expect(box('NEW')).not.toBeNull();
        });
    });

    it('L1-2: when that read fails, the old list is not sent', async () => {
        const { list, erase, queryClient } = setup();
        list.mockResolvedValueOnce(pageOf([X])).mockImplementation(refused);
        open();
        await vi.waitFor(() => {
            expect(box('X')).not.toBeNull();
        });
        tick('X');
        await close();
        await reread(queryClient);

        open();
        typePhrase();
        await screen.findAllByText(FAILED);

        expect(await sentIds(erase)).toEqual([]);
    });

    it('L1-3: a re-read that was running at the close does not answer for the next opening', async () => {
        const old = held();
        const next = held();
        const { list, queryClient } = setup();
        list.mockResolvedValueOnce(pageOf([X]))
            .mockReturnValueOnce(old.answer)
            .mockReturnValueOnce(next.answer);
        open();
        await vi.waitFor(() => {
            expect(box('X')).not.toBeNull();
        });
        await reread(queryClient);
        await close();
        await reread(queryClient);

        open();
        typePhrase();
        await old.give(pageOf([X]));

        expect(blocked()).toBe(true);
        expect(box('X')).toBeNull();

        await next.give(pageOf([NEW, X]));
        await vi.waitFor(() => {
            expect(box('NEW')).not.toBeNull();
        });
    });

    it('L1-3: the same when the close was during the second page', async () => {
        const old = held();
        const next = held();
        const { list, queryClient } = setup();
        list.mockResolvedValueOnce(pageOf([X], 1, true, 2))
            .mockReturnValueOnce(old.answer)
            .mockReturnValueOnce(next.answer)
            .mockResolvedValue(pageOf([W], 2, false, 3));
        open();
        await vi.waitFor(() => {
            expect(pageCalls(list, 2)).toBe(1);
        });
        await close();
        await reread(queryClient);

        open();
        typePhrase();
        await old.give(pageOf([W], 2, false, 2));

        expect(blocked()).toBe(true);
        expect(box('X')).toBeNull();

        await next.give(pageOf([NEW, X], 1, true, 3));
        await vi.waitFor(() => {
            expect(box('NEW')).not.toBeNull();
        });
        expect(box('W')).not.toBeNull();
    });
});
