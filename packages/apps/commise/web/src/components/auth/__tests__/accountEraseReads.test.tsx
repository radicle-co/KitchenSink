// @vitest-environment jsdom
/**
 * The erase dialog waits for the whole recipe list. The real read, pager, flow and dialog run under the app's own query
 * client; only the recipe service client is a double. Each case names the fault that turns it red.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { focusManager, onlineManager, QueryClientProvider } from '@tanstack/react-query';

import { createAppQueryClient } from '@commise/query';
import { RecipeStatus, RecipeVisibility, type Recipe } from '@kitchensink/recipe-core';
import { makeRecipe } from '@kitchensink/recipe-core/testing';
import { ForbiddenError, recipeServiceKeys } from '@kitchensink/recipe-service-client';
import { RecipeServiceProvider } from '@kitchensink/recipe-service-client/hooks';
import { createFakeRecipeServiceClient, makePaginatedResponse } from '@kitchensink/recipe-service-client/testing';

/** The account step: accepted unless a case refuses it. */
const { eraseMe } = vi.hoisted(() => ({ eraseMe: vi.fn(() => Promise.resolve<undefined>(undefined)) }));

vi.mock('@clerk/nextjs', () => ({
    useClerk: () => ({ loaded: true, status: 'ready', session: null }),
    useAuth: () => ({ signOut: vi.fn(() => Promise.resolve(undefined)), userId: 'user_cook' }),
}));
vi.mock('@/lib/navigation', () => ({ navigateTo: vi.fn() }));
vi.mock('@/hooks/useProfileServiceClient', () => ({
    useProfileServiceClient: () => ({ eraseMe }),
}));

const { AccountEraseForm } = await import('../AccountEraseForm');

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
                <AccountEraseForm />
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
    queryClient
        .getQueryCache()
        .find({ queryKey: recipeServiceKeys.recipeListInfinite({ pageSize: 100, sortBy: 'createdAt' }) });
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

    it('draws the deleted block of a whole list, with no box for a recipe that goes', async () => {
        const { list } = setup();
        list.mockResolvedValue(pageOf([X, FOOD]));
        open();

        expect(await screen.findByText('These will be deleted')).toBeTruthy();
        expect(screen.getByText('Recipe food')).toBeTruthy();
        expect(box('X')).not.toBeNull();
        expect(box('food')).toBeNull();
    });

    it('draws the line of a list that never loads, before any phrase is typed', async () => {
        const { list } = setup();
        list.mockImplementation(refused);
        open();

        expect(await screen.findByText(FAILED)).toBeTruthy();
    });

    it('says at the button that every private recipe goes, once a failed list meets the whole phrase', async () => {
        const { list } = setup();
        list.mockImplementation(refused);
        open();
        await screen.findByText(FAILED);

        typePhrase();

        expect(
            screen.getAllByText('Your recipes didn’t load. If you erase now, all your private recipes are deleted.'),
        ).not.toHaveLength(0);
    });

    it('draws the service’s reason over a recipe, with no box for it', async () => {
        const { list } = setup();
        list.mockResolvedValue(pageOf([owned('SRC', { notKeepableReason: 'source' }), X]));
        open();

        await screen.findByText('It was saved with a source, such as a web page or a book, so it can’t be public.');
        expect(screen.getByText('Recipe SRC')).toBeTruthy();
        expect(box('SRC')).toBeNull();
        expect(box('X')).not.toBeNull();
    });

    it('says none of the private recipes can be kept when each one has a reason', async () => {
        const { list } = setup();
        list.mockResolvedValue(pageOf([owned('SRC', { notKeepableReason: 'source' })]));
        open();

        await screen.findByText('None of your private recipes can be kept as they are.');
        expect(screen.queryByText('You have no private recipes to publish. Everything will be deleted.')).toBeNull();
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
    const REREAD_MS = 10_000;
    const HEARD = '[role="status"], [aria-live]';
    const READY = 'Your recipes have loaded. You can erase your data now.';

    const after = (ms: number): Promise<void> =>
        act(async () => {
            await vi.advanceTimersByTimeAsync(ms);
        });

    const useFalseClock = (): void => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        // The retry delay is jittered: the longest one, so a case can count the tries.
        vi.spyOn(Math, 'random').mockReturnValue(0.999);
    };

    const nothingToChoose = (): void => {
        expect(box('X')).toBeNull();
        expect(screen.queryByText('These will be deleted')).toBeNull();
        expect(screen.queryByText(FAILED)).toBeNull();
        expect(screen.queryByText(/no private recipes/i)).toBeNull();
        expect(blocked()).toBe(true);
    };

    /** The dialog open over a whole list with X chosen; `down` makes every later read fail until it is cleared. */
    const openWithTick = async (error: Error = new ForbiddenError(), recipes: Recipe[] = [X, FOOD]) => {
        const dialog = setup();
        const service: { down?: Error } = {};
        dialog.list.mockImplementation(() =>
            service.down === undefined ? Promise.resolve(pageOf(recipes)) : Promise.reject(service.down),
        );
        open();
        typePhrase();
        await vi.waitFor(() => {
            expect(box('X')).not.toBeNull();
        });
        tick('X');

        const fail = async (): Promise<void> => {
            service.down = error;
            await reread(dialog.queryClient);
            await vi.waitFor(
                () => {
                    expect(listQuery(dialog.queryClient)?.state.status).toBe('error');
                },
                { timeout: 30_000 },
            );
            await afterTimers();
        };

        const recover = (): void => {
            delete service.down;
        };

        return { ...dialog, fail, recover };
    };

    it.each([
        ['does not try again', new ForbiddenError()],
        ['tries again', new Error('server down')],
    ])('AE1: a failed re-read the client %s waits, reads again, and keeps the tick', async (_, error) => {
        useFalseClock();
        const { list, erase, fail, recover } = await openWithTick(error);

        await fail();

        nothingToChoose();
        expect(waiting()).toBe(true);
        fireEvent.click(confirm());
        expect(erase).not.toHaveBeenCalled();

        const calls = list.mock.calls.length;
        recover();
        await after(REREAD_MS);
        await vi.waitFor(() => {
            expect(box('X')).not.toBeNull();
        });

        expect(list).toHaveBeenCalledTimes(calls + 1);
        expect(ticked('X')).toBe(true);
        expect(screen.getByLabelText<HTMLInputElement>('Confirmation phrase').value).toBe(PHRASE);
        expect(blocked()).toBe(false);

        await after(3 * REREAD_MS);

        expect(list).toHaveBeenCalledTimes(calls + 1);
        expect(await sentIds(erase)).toEqual(['X']);
    });

    it('AE2: a list that grows and fails on its new page waits, then has both ticks', async () => {
        useFalseClock();
        const { list, erase, queryClient } = setup();
        const service = { grown: false, secondPageDown: true };
        list.mockImplementation((params) => {
            if (!service.grown) {
                return Promise.resolve(pageOf([X, W]));
            }

            if (params?.page !== 2) {
                return Promise.resolve(pageOf([NEW, X], 1, true, 3));
            }

            return service.secondPageDown ? refused() : Promise.resolve(pageOf([W], 2, false, 3));
        });
        open();
        typePhrase();
        await vi.waitFor(() => {
            expect(box('W')).not.toBeNull();
        });
        tick('X');
        tick('W');
        service.grown = true;

        await reread(queryClient);
        await vi.waitFor(() => {
            expect(listQuery(queryClient)?.state.status).toBe('error');
        });
        await afterTimers();

        // The first list, the re-read's first page, and the second page that failed.
        expect(list).toHaveBeenCalledTimes(3);
        nothingToChoose();
        expect(waiting()).toBe(true);
        fireEvent.click(confirm());
        expect(erase).not.toHaveBeenCalled();

        service.secondPageDown = false;
        await after(REREAD_MS);
        await vi.waitFor(() => {
            expect(box('NEW')).not.toBeNull();
        });

        expect(ticked('X')).toBe(true);
        expect(ticked('W')).toBe(true);
        const ids = await sentIds(erase);
        expect(ids).toHaveLength(2);
        expect(ids).toEqual(expect.arrayContaining(['W', 'X']));
    });

    it('AE4, E8: the list, the tick and the button stay while a re-read runs', async () => {
        const { list, queryClient } = setup();
        list.mockResolvedValueOnce(pageOf([X])).mockReturnValue(held().answer);
        open();
        typePhrase();
        await vi.waitFor(() => {
            expect(box('X')).not.toBeNull();
        });
        tick('X');

        await reread(queryClient);

        expect(listQuery(queryClient)?.state.fetchStatus).toBe('fetching');
        expect(ticked('X')).toBe(true);
        expect(blocked()).toBe(false);
    });

    it('AE4: a re-read that finds the list grown waits without a count until the new page is in', async () => {
        const second = held();
        const { list, queryClient } = setup();
        list.mockResolvedValueOnce(pageOf([X]))
            .mockResolvedValueOnce(pageOf([NEW], 1, true, 2))
            .mockReturnValueOnce(second.answer);
        open();
        typePhrase();
        await vi.waitFor(() => {
            expect(box('X')).not.toBeNull();
        });
        tick('X');

        await reread(queryClient);

        nothingToChoose();
        expect(screen.queryByText(/of 2/)).toBeNull();

        await second.give(pageOf([X], 2, false, 2));

        await vi.waitFor(() => {
            expect(box('NEW')).not.toBeNull();
        });
        expect(ticked('X')).toBe(true);
        expect(blocked()).toBe(false);
    });

    it('AE5: after a wait, a new opening whose read fails erases with no recipe', async () => {
        const { erase, fail } = await openWithTick();
        await fail();

        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        await afterTimers();
        open();
        typePhrase();
        await screen.findAllByText(FAILED);

        expect(await sentIds(erase)).toEqual([]);
    });

    it('AE6: a closed dialog reads no more', async () => {
        useFalseClock();
        const { list, fail } = await openWithTick();
        await fail();
        const calls = list.mock.calls.length;

        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        await after(3 * REREAD_MS);

        expect(list).toHaveBeenCalledTimes(calls);
    });

    it('AE7: three failed tries say the wait once, and the good read says its end once', async () => {
        useFalseClock();
        const { list, fail, recover } = await openWithTick();
        await fail();
        const lines = screen.getAllByText(WAIT, { selector: HEARD });
        const changes: MutationRecord[] = [];
        const observer = new MutationObserver((records) => {
            changes.push(...records);
        });

        for (const line of lines) {
            observer.observe(line, { childList: true, characterData: true, subtree: true });
        }

        const calls = list.mock.calls.length;

        for (let tries = 1; tries <= 3; tries += 1) {
            await after(REREAD_MS);
        }

        expect(list.mock.calls.length).toBeGreaterThanOrEqual(calls + 3);
        expect(changes).toEqual([]);
        const again = screen.getAllByText(WAIT, { selector: HEARD });
        expect(again).toHaveLength(lines.length);

        for (const [index, node] of again.entries()) {
            expect(node).toBe(lines[index]);
        }

        recover();
        await after(REREAD_MS);
        await vi.waitFor(() => {
            expect(box('X')).not.toBeNull();
        });
        observer.disconnect();

        expect(screen.getAllByText(READY, { selector: HEARD })).toHaveLength(1);
    });

    it('AE8: a press that runs keeps its choice through a failed re-read; refused, the dialog waits', async () => {
        useFalseClock();
        const refusal = Promise.withResolvers<never>();
        const { erase, fail, recover } = await openWithTick();
        erase.mockReturnValue(refusal.promise);
        expect(await sentIds(erase)).toEqual(['X']);

        await fail();

        expect(waiting()).toBe(false);
        expect(erase).toHaveBeenCalledTimes(1);

        refusal.reject(new ForbiddenError());

        await vi.waitFor(() => {
            expect(waiting()).toBe(true);
        });
        nothingToChoose();
        expect(erase).toHaveBeenCalledTimes(1);

        recover();
        await after(REREAD_MS);
        await vi.waitFor(() => {
            expect(ticked('X')).toBe(true);
        });
    });

    it('AE9: a slow try after a failure is not started again', async () => {
        useFalseClock();
        const slow = held();
        const { list, queryClient } = setup();
        list.mockResolvedValueOnce(pageOf([X]))
            .mockImplementationOnce(refused)
            .mockReturnValue(slow.answer);
        open();
        typePhrase();
        await vi.waitFor(() => {
            expect(box('X')).not.toBeNull();
        });
        await reread(queryClient);
        await vi.waitFor(() => {
            expect(listQuery(queryClient)?.state.status).toBe('error');
        });

        await after(REREAD_MS);
        expect(list).toHaveBeenCalledTimes(3);

        await after(15_000);
        expect(list).toHaveBeenCalledTimes(3);

        await slow.give(pageOf([X]));
        await vi.waitFor(() => {
            expect(box('X')).not.toBeNull();
        });
    });

    it('AE10: the focus stays in the dialog when the focused recipe goes, and does not move when it is back', async () => {
        useFalseClock();
        const { fail, recover } = await openWithTick();
        box('X')?.focus();
        expect(document.activeElement).toBe(box('X'));

        await fail();

        const dialog = screen.getByRole('dialog', { name: 'Erase my data' });
        expect(dialog.contains(document.activeElement)).toBe(true);
        const focused = document.activeElement;

        recover();
        await after(REREAD_MS);
        await vi.waitFor(() => {
            expect(box('X')).not.toBeNull();
        });

        expect(document.activeElement).toBe(focused);
    });

    it('AE11: a re-read parked without a connection waits, and only its answer brings the list back', async () => {
        const answer = held();
        const { list, erase, queryClient } = await openWithTick();
        list.mockImplementationOnce(() => {
            onlineManager.setOnline(false);

            return Promise.reject(new Error('lost'));
        }).mockReturnValueOnce(answer.answer);

        await reread(queryClient);
        await vi.waitFor(
            () => {
                expect(listQuery(queryClient)?.state.fetchStatus).toBe('paused');
            },
            { timeout: 5000 },
        );
        await afterTimers();

        nothingToChoose();
        expect(waiting()).toBe(true);
        fireEvent.click(confirm());
        expect(queryClient.getMutationCache().getAll()).toEqual([]);
        expect(erase).not.toHaveBeenCalled();
        const cancel = screen.getByRole('button', { name: 'Cancel' });
        expect(cancel.hasAttribute('disabled') || cancel.getAttribute('aria-disabled') === 'true').toBe(false);

        await act(() => {
            onlineManager.setOnline(true);

            return Promise.resolve();
        });
        await vi.waitFor(
            () => {
                expect(listQuery(queryClient)?.state.fetchStatus).toBe('fetching');
            },
            { timeout: 5000 },
        );
        await afterTimers();

        nothingToChoose();
        expect(screen.queryByText(READY, { selector: HEARD })).toBeNull();

        await answer.give(pageOf([X, FOOD]));

        await vi.waitFor(() => {
            expect(ticked('X')).toBe(true);
        });
        expect(blocked()).toBe(false);
    });

    it('AE1: the same when the second of two pages fails to be read again', async () => {
        useFalseClock();
        const { list, erase, queryClient } = setup();
        const service = { secondPageDown: false };
        list.mockImplementation((params) => {
            if (params?.page !== 2) {
                return Promise.resolve(pageOf([X], 1, true, 2));
            }

            return service.secondPageDown ? refused() : Promise.resolve(pageOf([W], 2, false, 2));
        });
        open();
        typePhrase();
        await vi.waitFor(() => {
            expect(box('W')).not.toBeNull();
        });
        tick('W');
        service.secondPageDown = true;

        await reread(queryClient);
        await vi.waitFor(() => {
            expect(listQuery(queryClient)?.state.status).toBe('error');
        });
        await afterTimers();

        nothingToChoose();
        fireEvent.click(confirm());
        expect(erase).not.toHaveBeenCalled();

        service.secondPageDown = false;
        await after(REREAD_MS);
        await vi.waitFor(() => {
            expect(ticked('W')).toBe(true);
        });
        expect(await sentIds(erase)).toEqual(['W']);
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

describe('the erase dialog — the order of the rows', () => {
    it('AE1: lists 101 recipes newest first, when the oldest is edited between two page reads', async () => {
        // "Recipe 1" is the newest, so A to Z is not the order of creation.
        let shelf = Array.from({ length: 101 }, (_, index) => {
            const day = new Date(Date.UTC(2026, 0, 200 - index)).toISOString();

            return owned(String(index + 1), { createdAt: day, updatedAt: day });
        });
        const { list } = setup();
        // Keeps state like the service: sorts by what the app asks for, and cuts pages by position.
        list.mockImplementation((params) => {
            const sortBy = params?.sortBy ?? 'updatedAt';
            const sorted = [...shelf].sort((a, b) =>
                sortBy === 'title' ? a.title.localeCompare(b.title) : b[sortBy].localeCompare(a[sortBy]),
            );
            const page = params?.page ?? 1;

            shelf = shelf.map((recipe) =>
                recipe.id === '101' ? { ...recipe, updatedAt: '2027-01-01T00:00:00.000Z' } : recipe,
            );

            return Promise.resolve(
                pageOf(sorted.slice((page - 1) * 100, page * 100), page, page * 100 < sorted.length, sorted.length),
            );
        });
        open();
        await vi.waitFor(() => {
            expect(pageCalls(list, 2)).toBe(1);
        });
        await afterTimers();

        expect(screen.getAllByRole('checkbox').map((element) => element.textContent)).toEqual(
            Array.from({ length: 101 }, (_, index) => `Recipe ${String(index + 1)}`),
        );
    });
});

describe('the erase dialog — the choice through a growing list and a refused step', () => {
    const others = Array.from({ length: 98 }, (_, index) => owned(`R${String(index)}`));
    const ACCEPTED = { jobId: 'job-1', status: 'queued' } as const;

    /** Press Erase and wait for the recipe request with that place in the list. */
    const pressFor = async (erase: ReturnType<typeof setup>['erase'], call: number): Promise<void> => {
        await vi.waitFor(() => {
            expect(blocked()).toBe(false);
        });
        fireEvent.click(confirm());
        await vi.waitFor(() => {
            expect(erase).toHaveBeenCalledTimes(call);
        });
        await afterTimers();
    };

    const idsSent = (erase: ReturnType<typeof setup>['erase']) =>
        erase.mock.calls.map(([input]) => input.publishRecipeIds);

    it('keeps both ticks while a later page is missing, and sends both again after the list lost one', async () => {
        const { list, erase, queryClient } = setup();
        erase.mockResolvedValue(ACCEPTED);
        eraseMe.mockRejectedValueOnce(new ForbiddenError());
        list.mockResolvedValue(pageOf([X, ...others, W]));
        open();
        typePhrase();
        await vi.waitFor(() => {
            expect(box('W')).not.toBeNull();
        });
        tick('X');
        tick('W');

        // The list grows to 101, so W now stands on page 2, and page 2 fails.
        const first = pageOf([X, NEW, ...others], 1, true, 101);
        list.mockImplementation((params) => (params?.page === 2 ? refused() : Promise.resolve(first)));
        await reread(queryClient);
        await vi.waitFor(() => {
            expect(blocked()).toBe(true);
        });
        fireEvent.click(confirm());
        expect(erase).not.toHaveBeenCalled();

        list.mockImplementation((params) => Promise.resolve(params?.page === 2 ? pageOf([W], 2, false, 101) : first));
        await reread(queryClient);
        await pressFor(erase, 1);

        list.mockReset().mockResolvedValue(pageOf([NEW, ...others, W]));
        await reread(queryClient);
        await pressFor(erase, 2);

        expect(idsSent(erase)).toEqual([
            ['X', 'W'],
            ['X', 'W'],
        ]);
    });

    it('can choose once a list that never loaded has loaded after a refused recipe step', async () => {
        const { list, erase, queryClient } = setup();
        erase.mockRejectedValueOnce(new ForbiddenError()).mockReturnValue(new Promise(() => undefined));
        list.mockImplementation(refused);
        open();
        typePhrase();
        await screen.findAllByText(FAILED);
        await pressFor(erase, 1);

        // The hook does not read again by itself after a failure: the invalidation starts the read.
        list.mockReset().mockResolvedValue(pageOf([X, W]));
        await reread(queryClient);
        await vi.waitFor(() => {
            expect(box('X')).not.toBeNull();
        });
        tick('X');
        tick('W');
        await pressFor(erase, 2);

        expect(idsSent(erase)).toEqual([[], ['X', 'W']]);
    });

    it('draws no list in the retry of a press that was made without one', async () => {
        const { list, erase, queryClient } = setup();
        erase.mockResolvedValue(ACCEPTED);
        eraseMe.mockRejectedValueOnce(new ForbiddenError());
        list.mockImplementation(refused);
        open();
        typePhrase();
        await screen.findAllByText(FAILED);
        await pressFor(erase, 1);

        list.mockReset().mockResolvedValue(pageOf([X, W]));
        await reread(queryClient);
        await vi.waitFor(() => {
            expect(listQuery(queryClient)?.state.status).toBe('success');
        });
        await afterTimers();

        // The new read was answered with both recipes, and the locked dialog still draws neither.
        expect(JSON.stringify(listQuery(queryClient)?.state.data)).toContain('Recipe W');
        expect(box('X')).toBeNull();
        await pressFor(erase, 2);
        expect(idsSent(erase)).toEqual([[], []]);
    });
});
