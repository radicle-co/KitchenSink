// @vitest-environment jsdom
/**
 * A running erasure or account closure acts for ONE cook (ADR-0054). The app's real providers, clients, token source
 * and query client run; only `fetch` and Clerk are doubled. One session object changes, as Clerk's live session does,
 * and each case compares the whole list of erase and close requests that left, each with the bearer it carried.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import { accountDangerMessages } from '@commise/features-account/danger';
import { profileMessages } from '@commise/features-account/profile';

const { session, signOut } = vi.hoisted(() => {
    const listeners = new Set<() => void>();
    const state = { cook: 'user_A' as string | undefined };

    return {
        signOut: vi.fn(),
        session: {
            state,
            subscribe: (listener: () => void) => {
                listeners.add(listener);

                return () => listeners.delete(listener);
            },
            /** Make `cook` the signed-in one, without telling React (a sign-out does that itself). */
            set: (cook: string | undefined) => {
                state.cook = cook;
                listeners.forEach((listener) => {
                    listener();
                });
            },
        },
    };
});

vi.mock('@clerk/nextjs', async () => {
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
            const userId = useSyncExternalStore(session.subscribe, () => session.state.cook);

            return { userId: userId ?? null, isLoaded: true, isSignedIn: userId !== undefined, getToken, signOut };
        },
    };
});
vi.mock('@/lib/navigation', () => ({ navigateTo: vi.fn() }));

const { navigateTo } = await import('@/lib/navigation');

const { RecipeProviders } = await import('@/components/recipes/RecipeProviders');
const { AccountEraseForm } = await import('../AccountEraseForm');
const { AccountCloseForm } = await import('../AccountCloseForm');

const { close } = accountDangerMessages.en;
const signOutLabel = profileMessages.en.signOut;

type Leg = 'recipes' | 'account' | 'close';

/** What the service answers to the next sends of one erase request. A held answer waits for `release`. */
const script: Record<Leg, Array<'busy' | 'held'>> = { recipes: [], account: [], close: [] };
let sent: Array<readonly [Leg, string]> = [];
let release: () => void = () => undefined;
/** Every bearer that left, whatever the address. */
let bearers: string[] = [];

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
        const next = script[leg].shift();

        if (next === 'busy') {
            return answer(503, { message: 'busy' }, { 'retry-after': '2' });
        }

        if (next === 'held') {
            await new Promise<void>((resolve) => {
                release = resolve;
            });
        }

        return answer(closing ? 200 : 202, accepted[leg]);
    }

    return answer(200, { data: [], total: 0, page: 1, pageSize: 100, hasMore: false });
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

/** The page inside the app's providers; `onPage: false` is the cook having left it. */
const app = (onPage: boolean) => <RecipeProviders>{onPage ? <AccountEraseForm /> : <p>elsewhere</p>}</RecipeProviders>;

const row = () => screen.getByRole('button', { name: 'Erase my data' });

async function confirm(): Promise<ReturnType<typeof render>> {
    const view = render(app(true));
    fireEvent.click(row());
    await settle(0);
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Confirmation phrase'), { target: { value: 'ERASE MY DATA' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Erase my data' }));
    await settle(0);

    return view;
}

/** What the alert regions on the screen say; an empty region says nothing. */
const alerts = (): string[] =>
    screen
        .queryAllByRole('alert')
        .map((region) => region.textContent ?? '')
        .filter((text) => text !== '');

/** The next cook sees no dialog, no message and no sign-out recovery, and keeps their session. */
function expectUntouched(cook: string): void {
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(alerts()).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
    expect(signOut).not.toHaveBeenCalled();
    expect(session.state.cook).toBe(cook);
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(fakeFetch));
    session.state.cook = 'user_A';
    signOut.mockReset().mockImplementation(() => {
        session.set(undefined);

        return Promise.resolve();
    });
    script.recipes = [];
    script.account = [];
    script.close = [];
    vi.mocked(navigateTo).mockReset();
    sent = [];
    bearers = [];
});

afterEach(() => {
    cleanup();
    onlineManager.setOnline(true);
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('account erasure (web) — the cook stays', () => {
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
] as const)('account erasure (web) — another cook signs in while %s', (_name, left) => {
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

describe('account erasure (web) — another cook signs in during the account step', () => {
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
] as const)('account erasure (web) — the erase row after a change to %s', (_name, cooks) => {
    const changeAll = async (): Promise<void> => {
        for (const cook of cooks) {
            await change(cook);
        }
    };

    it('opens no dialog until the row is pressed', async () => {
        render(app(true));
        fireEvent.click(row());
        await settle(0);

        await changeAll();

        expect(screen.queryByRole('dialog')).toBeNull();
        fireEvent.click(row());
        expect(screen.getByRole('dialog')).toBeTruthy();
    });

    it('shows no message and no sign-out recovery from before', async () => {
        // Clerk empties the session when its sign-out starts, so the refusal that leaves the cook signed in is the one
        // before it: no connection. It begins after the press, because a request made offline waits.
        script.account = ['held'];
        await confirm();
        onlineManager.setOnline(false);
        await actAndFlush(release);
        await settle();
        expect(alerts()).toEqual([expect.stringContaining('we couldn’t sign you out')]);
        expect(signOut).not.toHaveBeenCalled();

        await changeAll();

        expect(alerts()).toEqual([]);
        expect(screen.queryByText(/we couldn’t sign you out/)).toBeNull();
        expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
    });
});

describe('account erasure (web) — with nobody signed in', () => {
    it('opens no dialog when the row is pressed', async () => {
        session.state.cook = undefined;
        render(app(true));

        fireEvent.click(row());
        await settle(0);

        expect(screen.queryByRole('dialog')).toBeNull();
    });
});

describe('account closure (web) — one cook', () => {
    const closeRow = () => screen.getByRole('button', { name: /^Close account/ });

    /** Open the confirmation from the row. */
    async function openConfirm(): Promise<void> {
        render(
            <RecipeProviders>
                <AccountCloseForm />
            </RecipeProviders>,
        );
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
        render(
            <RecipeProviders>
                <AccountCloseForm />
            </RecipeProviders>,
        );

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
        expect(navigateTo).toHaveBeenCalledTimes(1);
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
        expect(navigateTo).not.toHaveBeenCalled();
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
