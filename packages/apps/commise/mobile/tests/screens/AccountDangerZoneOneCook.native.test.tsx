// @vitest-environment jsdom
/**
 * A running erasure or account closure acts for ONE cook (ADR-0054), on the phone. The app's real gate, clients, token
 * source, sign-out command and query client run; only `fetch`, Clerk and device storage are doubled. One session object
 * changes, as Clerk's live session does, and each case compares the whole list of erase and close requests that left,
 * each with its bearer.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { render } from '@commise/ui/testing/tamagui';
import { accountDangerMessages } from '@commise/features-account/danger';
import { profileMessages } from '@commise/features-account/profile';
import { RecipeStatus, RecipeVisibility } from '@kitchensink/recipe-core';
import { erasureRequestSchema } from '@kitchensink/schema-recipe';
import { makeRecipe } from '@kitchensink/recipe-core/testing';
import { createAppQueryClient } from '@commise/query';
import { onlineManager, QueryClientProvider, type QueryClient } from '@tanstack/react-query';

const { session, signOut, clearReviewRecord } = vi.hoisted(() => {
    const listeners = new Set<() => void>();
    /** `drawn` holds the cook on the screen after the session has emptied. */
    const state: { cook: string | undefined; drawn: string | undefined } = { cook: 'user_A', drawn: undefined };

    return {
        signOut: vi.fn(),
        clearReviewRecord: vi.fn(),
        session: {
            state,
            subscribe: (listener: () => void) => {
                listeners.add(listener);

                return () => listeners.delete(listener);
            },
            /** Make `cook` the signed-in one. */
            set: (cook: string | undefined) => {
                state.cook = cook;
                listeners.forEach((listener) => {
                    listener();
                });
            },
        },
    };
});

vi.mock('@clerk/expo', async () => {
    const { useSyncExternalStore } = await import('react');
    const getToken = () => Promise.resolve(session.state.cook === undefined ? null : `tok-${session.state.cook}`);
    const clerk = {
        loaded: true,
        status: 'ready',
        get session() {
            const { cook } = session.state;

            return cook === undefined ? null : { id: `sess_${cook}`, user: { id: cook }, getToken };
        },
    };

    return {
        useClerk: () => clerk,
        useAuth: () => {
            const userId = useSyncExternalStore(session.subscribe, () => session.state.drawn ?? session.state.cook);

            return { userId: userId ?? null, isLoaded: true, isSignedIn: userId !== undefined, getToken, signOut };
        },
    };
});
vi.mock('../../src/observability/sentryErrorReporter.js', () => ({ reportErrorToSentry: vi.fn() }));
vi.mock('../../src/storage/storeReviewRecord.js', () => ({ nativeStoreReviewRecord: { clear: clearReviewRecord } }));
vi.mock('../../src/storage/outboxStore.js', async () => ({
    createNativeOutboxStore: (await vi.importActual<typeof import('@kitchensink/sync')>('@kitchensink/sync'))
        .createMemoryOutboxStore,
}));

const { AccountDangerZone } = await import('../../src/components/account/AccountDangerZone.js');
const { RecipeServiceGate } = await import('../../src/providers/RecipeServiceGate.js');

const { close, erase } = accountDangerMessages.en;
const signOutLabel = profileMessages.en.signOut;

type Leg = 'recipes' | 'account' | 'close';

/** What the service answers to the next sends of one erase request. A held answer waits for `release`. */
const script: Record<Leg, Array<'busy' | 'held' | 'refused'>> = { recipes: [], account: [], close: [] };
let sent: Array<readonly [Leg, string]> = [];
let release: () => void = () => undefined;
/** Every bearer that left, whatever the address. */
let bearers: string[] = [];
/** The cook's recipes, and the choice each recipe erasure carried. */
let owned: unknown[] = [];
let choices: unknown[] = [];
/** The wire takes recipe ids as UUIDs, and refuses the request before it leaves otherwise. */
const RECIPE_IDS = { X: '00000000-0000-4000-8000-00000000000a', Y: '00000000-0000-4000-8000-00000000000b' };

const answer = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

const accepted: Record<Leg, unknown> = {
    recipes: { jobId: 'job-1', status: 'queued' },
    account: { sub: 'usr', erasedAt: '2026-01-01T00:00:00.000Z', message: 'Accepted.' },
    close: { sub: 'usr', deletedAt: '2026-01-01T00:00:00.000Z', message: 'Closed.' },
};

const fakeFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init);
    const path = new URL(request.url).pathname;
    const bearer = request.headers.get('authorization')?.replace('Bearer ', '');

    if (bearer !== undefined) {
        bearers.push(bearer);
    }

    const closing = request.method === 'DELETE' && path.endsWith('/users/me');

    if (closing || (request.method === 'POST' && path.endsWith('/erasure'))) {
        const erasing: Leg = path.includes('/users/me/') ? 'account' : 'recipes';
        const leg: Leg = closing ? 'close' : erasing;
        sent.push([leg, bearer ?? '']);

        if (leg === 'recipes') {
            choices.push(erasureRequestSchema.parse(await request.clone().json()).publishRecipeIds);
        }

        const next = script[leg].shift();

        if (next === 'busy') {
            return answer(503, { message: 'busy' }, { 'retry-after': '2' });
        }

        if (next === 'refused') {
            return answer(422, { message: 'refused' });
        }

        if (next === 'held') {
            const held = Promise.withResolvers<undefined>();

            release = () => {
                held.resolve(undefined);
            };

            await held.promise;
        }

        return answer(closing ? 200 : 202, accepted[leg]);
    }

    return answer(200, { data: owned, total: owned.length, page: 1, pageSize: 100, hasMore: false });
};

/** Let every pending answer, retry wait and drawing happen. */
const settle = async (ms = 60_000): Promise<void> => {
    await act(() => vi.advanceTimersByTimeAsync(ms));
};

/** Run `step` in an `act` that also lets what it queued happen. */
const actAndFlush = async (step: () => void): Promise<void> => {
    await act(() => {
        step();

        return Promise.resolve();
    });
};

const change = async (cook: string | undefined): Promise<void> => {
    await actAndFlush(() => {
        session.set(cook);
    });
};

let queryClient: QueryClient;

/** The screen inside the app's providers; `onPage: false` is the cook having left it. */
const app = (onPage: boolean) => (
    <QueryClientProvider client={queryClient}>
        <RecipeServiceGate>{onPage ? <AccountDangerZone /> : null}</RecipeServiceGate>
    </QueryClientProvider>
);

const renderZone = (): ReturnType<typeof render> => render(app(true));

const row = () => screen.getByRole('button', { name: 'Erase my data' });

async function confirm(): Promise<ReturnType<typeof render>> {
    const view = renderZone();
    fireEvent.click(row());
    await settle(0);
    fireEvent.change(screen.getByLabelText('Confirmation phrase'), { target: { value: 'ERASE MY DATA' } });
    const buttons = screen.getAllByRole('button', { name: 'Erase my data' });
    fireEvent.click(buttons[buttons.length - 1]);
    await settle(0);

    return view;
}

/** The next cook sees no dialog, no message and no sign-out recovery, and keeps their session. */
function expectUntouched(cook: string): void {
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText(erase.signOutFailed)).toBeNull();
    expect(screen.queryByRole('button', { name: signOutLabel })).toBeNull();
    expect(signOut).not.toHaveBeenCalled();
    expect(session.state.cook).toBe(cook);
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(fakeFetch));
    queryClient = createAppQueryClient('browser');
    session.state.cook = 'user_A';
    session.state.drawn = undefined;
    signOut.mockReset().mockImplementation(() => {
        session.set(undefined);

        return Promise.resolve();
    });
    clearReviewRecord.mockReset().mockResolvedValue(undefined);
    script.recipes = [];
    script.account = [];
    script.close = [];
    sent = [];
    bearers = [];
    owned = [];
    choices = [];
});

afterEach(() => {
    cleanup();
    onlineManager.setOnline(true);
    queryClient.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('account erasure (mobile) — the cook stays', () => {
    it('sends a refused account step again and then signs out once', async () => {
        script.account = ['busy'];

        await confirm();
        await settle();

        expect(sent).toEqual([
            ['recipes', 'tok-user_A'],
            ['account', 'tok-user_A'],
            ['account', 'tok-user_A'],
        ]);
        expect(signOut).toHaveBeenCalledTimes(1);
    });
});

describe.each([
    ['the dialog is open', false],
    ['the page was left', true],
] as const)('account erasure (mobile) — another cook signs in while %s', (_name, left) => {
    /** Leave the page if the case says so, then change the cook and forget what left before. */
    async function changeCook(view: ReturnType<typeof render>): Promise<void> {
        if (left) {
            view.rerender(app(false));
        }

        await change('user_B');
        bearers = [];
    }

    it('sends nothing more once the recipe request is accepted', async () => {
        script.recipes = ['held'];
        const view = await confirm();
        await changeCook(view);

        await actAndFlush(release);
        await settle();

        expect(sent).toEqual([['recipes', 'tok-user_A']]);
        expect(bearers).not.toContain('tok-user_A');
        view.rerender(app(true));
        expectUntouched('user_B');
    });

    it('does not send a refused recipe request again', async () => {
        script.recipes = ['busy'];
        const view = await confirm();
        expect(sent).toHaveLength(1);
        await changeCook(view);

        await settle();

        expect(sent).toEqual([['recipes', 'tok-user_A']]);
        view.rerender(app(true));
        expectUntouched('user_B');
    });
});

describe('account erasure (mobile) — another cook signs in during the account step', () => {
    it('does not send a refused account request again', async () => {
        script.account = ['busy'];
        await confirm();
        expect(sent).toHaveLength(2);
        await change('user_B');

        await settle();

        expect(sent).toEqual([
            ['recipes', 'tok-user_A'],
            ['account', 'tok-user_A'],
        ]);
        expectUntouched('user_B');
    });

    it('lets an accepted account request stand and signs nobody out', async () => {
        script.account = ['held'];
        await confirm();
        await change('user_B');

        await actAndFlush(release);
        await settle();

        expect(sent).toEqual([
            ['recipes', 'tok-user_A'],
            ['account', 'tok-user_A'],
        ]);
        expectUntouched('user_B');
    });
});

describe.each([
    ['another cook', ['user_B']],
    ['nobody, and then the same cook', [undefined, 'user_A']],
] as const)('account erasure (mobile) — the erase row after a change to %s', (_name, cooks) => {
    const changeAll = async (): Promise<void> => {
        for (const cook of cooks) {
            await change(cook);
        }
    };

    it('opens no dialog until the row is pressed', async () => {
        renderZone();
        fireEvent.click(row());
        await settle(0);

        await changeAll();

        expect(screen.queryByRole('dialog')).toBeNull();
        fireEvent.click(row());
        expect(screen.getAllByRole('dialog').length).toBeGreaterThan(0);
    });

    it('shows no message and no sign-out recovery from before', async () => {
        // Clerk empties the session when its sign-out starts, so the refusal that leaves the cook signed in is the one
        // before it: no connection. It begins after the press, because a request made offline waits.
        script.account = ['held'];
        await confirm();
        onlineManager.setOnline(false);
        await actAndFlush(release);
        await settle();
        expect(screen.getByText(erase.signOutFailed)).toBeTruthy();
        expect(signOut).not.toHaveBeenCalled();

        await changeAll();

        expect(screen.queryByText(erase.signOutFailed)).toBeNull();
        expect(screen.queryByRole('button', { name: signOutLabel })).toBeNull();
    });
});

describe('account erasure (mobile) — another cook signs in while this cook’s review record is being cleared', () => {
    it('signs nobody out', async () => {
        let cleared: () => void = () => undefined;
        clearReviewRecord.mockImplementation(() => {
            const held = Promise.withResolvers<undefined>();

            cleared = () => {
                held.resolve(undefined);
            };

            return held.promise;
        });
        await confirm();
        expect(clearReviewRecord).toHaveBeenCalledTimes(1);
        await change('user_B');

        await actAndFlush(cleared);
        await settle();

        expectUntouched('user_B');
    });
});

describe('account erasure (mobile) — with nobody signed in', () => {
    it('opens no dialog when the row is pressed', async () => {
        session.state.cook = undefined;
        renderZone();

        fireEvent.click(row());
        await settle(0);

        expect(screen.queryByRole('dialog')).toBeNull();
    });
});

describe('account closure (mobile) — one cook', () => {
    const closeRow = () => screen.getByRole('button', { name: /^Close account/ });

    /** Open the confirmation from the row. */
    async function openConfirm(): Promise<void> {
        renderZone();
        fireEvent.click(closeRow());
        await settle(0);
    }

    async function confirmClose(): Promise<void> {
        await openConfirm();
        const buttons = screen.getAllByRole('button', { name: close.confirm });
        fireEvent.click(buttons[buttons.length - 1]);
        await settle(0);
    }

    it('opens no confirmation and sends nothing with nobody signed in', async () => {
        session.state.cook = undefined;
        renderZone();

        fireEvent.click(closeRow());
        await settle(0);

        expect(screen.queryByText(close.title)).toBeNull();
        expect(sent).toEqual([]);
    });

    it('closes once and signs out once while the cook stays', async () => {
        await confirmClose();
        await settle();

        expect(sent).toEqual([['close', 'tok-user_A']]);
        expect(signOut).toHaveBeenCalledTimes(1);
    });

    it('lets an accepted close stand and signs nobody out when another cook signed in', async () => {
        script.close = ['held'];
        await confirmClose();
        await change('user_B');

        await actAndFlush(release);
        await settle();

        expect(sent).toEqual([['close', 'tok-user_A']]);
        expect(screen.queryByText(close.signOutFailed)).toBeNull();
        expect(screen.queryByRole('button', { name: signOutLabel })).toBeNull();
        expect(signOut).not.toHaveBeenCalled();
        expect(session.state.cook).toBe('user_B');
        expect(screen.queryByText(close.closedLabel)).toBeNull();
        fireEvent.click(closeRow());
        await settle(0);
        expect(screen.getByText(close.title)).toBeTruthy();
    });

    it.each([
        ['another cook', ['user_B']],
        ['nobody, and then the same cook', [undefined, 'user_A']],
    ] as const)('drops the open confirmation after a change to %s', async (_name, cooks) => {
        await openConfirm();
        expect(screen.getByText(close.title)).toBeTruthy();

        for (const cook of cooks) {
            await change(cook);
        }

        expect(screen.queryByText(close.title)).toBeNull();
        fireEvent.click(closeRow());
        await settle(0);
        fireEvent.click(screen.getByRole('button', { name: close.cancel }));
        await settle();
        expect(sent).toEqual([]);
    });

    it.each([
        ['another cook', ['user_B']],
        ['nobody, and then the same cook', [undefined, 'user_A']],
    ] as const)('shows no closed row and no recovery from before after a change to %s', async (_name, cooks) => {
        script.close = ['held'];
        await confirmClose();
        onlineManager.setOnline(false);
        await actAndFlush(release);
        await settle();
        expect(screen.getByText(close.signOutFailed)).toBeTruthy();
        expect(screen.getByText(close.closedLabel)).toBeTruthy();

        for (const cook of cooks) {
            await change(cook);
        }

        expect(screen.queryByText(close.signOutFailed)).toBeNull();
        expect(screen.queryByText(close.closedLabel)).toBeNull();
        expect(screen.queryByRole('button', { name: signOutLabel })).toBeNull();
    });
});

/** The dialog's confirm: the last control of that name, after the row that opened the dialog. */
const confirmButton = (): HTMLElement => {
    const button = screen.getAllByRole('button', { name: 'Erase my data' }).at(-1);

    if (button === undefined) {
        throw new Error('no confirm button');
    }

    return button;
};

const isOff = (element: HTMLElement): boolean =>
    element.hasAttribute('disabled') || element.getAttribute('aria-disabled') === 'true';

describe('account erasure (mobile) — the choice is locked from the press', () => {
    const owns = (id: keyof typeof RECIPE_IDS) =>
        makeRecipe({
            id: RECIPE_IDS[id],
            title: `Recipe ${id}`,
            visibility: RecipeVisibility.PRIVATE,
            status: RecipeStatus.PUBLISHED,
        });
    const box = (id: string) => screen.getByRole('checkbox', { name: `Recipe ${id}` });
    const state = (id: string) => [box(id).getAttribute('aria-checked'), box(id).getAttribute('aria-disabled')];
    /** Seen and heard: the line and the announcer both hold the words. */
    const sentence = () => screen.queryAllByText(erase.donateLocked).at(0) ?? null;

    beforeEach(() => {
        owned = [owns('X'), owns('Y')];
    });

    /** In the open dialog: tick `tick`, type the phrase and press. */
    async function press(tick: readonly string[] = []): Promise<void> {
        await settle(0);

        for (const id of tick) {
            fireEvent.click(box(id));
        }

        fireEvent.change(screen.getByLabelText('Confirmation phrase'), { target: { value: 'ERASE MY DATA' } });
        fireEvent.click(confirmButton());
        await settle();
    }

    const reopen = async (): Promise<void> => {
        fireEvent.click(screen.getByRole('button', { name: erase.cancel }));
        fireEvent.click(row());
        await settle(0);
    };

    const expectLockedOnX = (): void => {
        expect(state('X')).toEqual(['true', 'true']);
        expect(state('Y')).toEqual(['false', 'true']);
        expect(sentence()).not.toBeNull();
    };

    it('AE1, AE4: locks after the account step fails, and the retry sends the same choice', async () => {
        script.account = ['refused'];
        renderZone();
        fireEvent.click(row());
        await press(['X']);

        expectLockedOnX();
        fireEvent.click(box('Y'));
        expect(state('Y')).toEqual(['false', 'true']);

        fireEvent.click(confirmButton());
        await settle();

        expect(choices).toEqual([[RECIPE_IDS.X], [RECIPE_IDS.X]]);
        expect(signOut).toHaveBeenCalledTimes(1);
    });

    it('AE7: stays locked after Cancel and after the page was left', async () => {
        script.account = ['refused'];
        const view = renderZone();
        fireEvent.click(row());
        await press(['X']);

        await reopen();
        expectLockedOnX();

        fireEvent.click(screen.getByRole('button', { name: erase.cancel }));
        view.rerender(app(false));
        view.rerender(app(true));
        fireEvent.click(row());
        await press();

        expect(choices).toEqual([[RECIPE_IDS.X], [RECIPE_IDS.X]]);
    });

    it('AE19: a dialog opened over a running try is locked and sends nothing more', async () => {
        script.account = ['held'];
        const view = renderZone();
        fireEvent.click(row());
        await press(['X']);
        view.rerender(app(false));
        view.rerender(app(true));
        fireEvent.click(row());
        await settle(0);

        expect([state('X'), state('Y')]).toEqual([
            ['true', 'true'],
            ['false', 'true'],
        ]);
        // The recipe step is not yet known to have passed, so no sentence says that it did.
        expect(sentence()).toBeNull();
        await press();

        expect(choices).toEqual([[RECIPE_IDS.X]]);
    });

    it('holds Erase off and busy after a success while the cook is still drawn, then draws no dialog', async () => {
        const drawnOff: boolean[] = [];
        const observer = new MutationObserver(() => {
            // The native modal carries the role on more than one node.
            if (screen.queryAllByRole('dialog').length > 0) {
                drawnOff.push(isOff(confirmButton()));
            }
        });
        signOut.mockImplementation(() => {
            observer.observe(document.body, { subtree: true, childList: true, attributes: true });
            session.state.drawn = 'user_A';
            session.set(undefined);

            return Promise.resolve();
        });
        renderZone();
        fireEvent.click(row());
        await press();

        expect(signOut).toHaveBeenCalledTimes(1);
        // The attempt SUCCEEDED, so what is read below is the button after a success and not a running one.
        const attempts = queryClient.getMutationCache().findAll({ mutationKey: ['accountErasure', 'user_A'] });
        expect(attempts.map((attempt) => attempt.state.status)).toEqual(['success']);
        expect(confirmButton().getAttribute('aria-busy')).toBe('true');
        expect(isOff(confirmButton())).toBe(true);
        observer.disconnect();
        expect(drawnOff.length).toBeGreaterThan(0);
        expect(drawnOff).not.toContain(false);

        await actAndFlush(() => {
            session.state.drawn = undefined;
            session.set(undefined);
        });

        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('draws the failed sign-out of one cook for no other, in no drawing', async () => {
        script.account = ['held'];
        renderZone();
        fireEvent.click(row());
        await press();
        onlineManager.setOnline(false);
        await actAndFlush(release);
        await settle();
        expect(screen.getByRole('button', { name: signOutLabel })).toBeTruthy();

        const drawn: string[] = [];
        const observer = new MutationObserver(() => drawn.push(document.body.textContent));
        observer.observe(document.body, { subtree: true, childList: true, characterData: true });
        await change('user_B');
        // Read at once: a message that only stays makes no change for the observer to see.
        expect(document.body.textContent).not.toContain(erase.signOutFailed);
        await settle();
        observer.disconnect();

        expect(drawn.length).toBeGreaterThan(0);
        expect(drawn.join()).not.toContain(erase.signOutFailed);
    });

    it.each([
        ['another cook', ['user_B']],
        ['the same cook, signed out and in again', [undefined, 'user_A']],
    ] as const)('AE15, H6: holds no lock for %s', async (_name, cooks) => {
        script.account = ['refused'];
        renderZone();
        fireEvent.click(row());
        await press(['X']);

        for (const cook of cooks) {
            await change(cook);
        }

        expect(screen.queryByRole('dialog')).toBeNull();
        fireEvent.click(row());
        await settle(0);

        expect(state('X')).toEqual(['false', null]);
        expect(sentence()).toBeNull();
    });

    it.each(['recipes', 'account'] as const)(
        'AE18, AE44: after a failed sign-out, a try that fails at the %s step shows no error line',
        async (leg) => {
            script.account = ['held'];
            renderZone();
            fireEvent.click(row());
            await press(['X']);
            onlineManager.setOnline(false);
            await actAndFlush(release);
            await settle();
            /** The assertive region that holds the page's sign-out message. */
            const regionOfMessage = (): number =>
                [...document.querySelectorAll('[aria-live="assertive"]')].findIndex((node) =>
                    node.textContent.includes(erase.signOutFailed),
                );
            const firstRegion = regionOfMessage();
            expect(firstRegion).toBeGreaterThanOrEqual(0);
            expect(screen.queryByRole('dialog')).toBeNull();
            await actAndFlush(() => {
                onlineManager.setOnline(true);
            });
            fireEvent.click(row());
            await settle(0);
            expectLockedOnX();

            const drawn: string[] = [];
            const observer = new MutationObserver(() => drawn.push(document.body.textContent));
            observer.observe(document.body, { subtree: true, childList: true, characterData: true });
            script[leg].push('refused');
            await press();
            observer.disconnect();

            expect(screen.queryByRole('dialog')).toBeNull();
            expect(drawn.join()).not.toContain(erase.errorUnfinished);
            expect(screen.getByRole('button', { name: signOutLabel })).toBeTruthy();
            // The second failure stands in the other region, so the same words are said again.
            expect(regionOfMessage()).not.toBe(firstRegion);
            expect(regionOfMessage()).toBeGreaterThanOrEqual(0);
        },
    );
});
