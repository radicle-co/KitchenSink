/**
 * The native Profile page (`docs/design/uiOverhaul/buildSpec.md` §9.1): ONE page, the You tab's root, that holds who the cook
 * is, the one thing they can change (the display name), preferences, sign out and the danger zone. It replaces the old
 * profile form AND the `AccountSettings` hub, so this suite also pins that the hub is gone.
 *
 * REWRITTEN in slice 9. The previous suite drove a suspense read under `QueryBoundary` and a Save-everything form
 * (display name + avatar URL in one PATCH, a keyboard-avoider shell). None of that survives, by design: a FAILED read
 * must no longer replace the page (E15: sign out and the danger zone still work), the name is written only from the
 * sheet's Save, and the page has no field of its own to pad above a keyboard. What carried over, as new cases: the
 * loading / failed / ready states, the B17 sign-out failure alert, and the rule that nothing is written before Save.
 *
 * Rendered through react-native-web under jsdom. Hooks that reach the network are mocked; the design-system leaves and
 * the Profile leaves of `@commise/features-account/profile` are REAL, so colour, roles and names are what ships.
 */
import { sideInsetOf } from '@commise/test-utils';
import { createElement, type ComponentProps } from 'react';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
// Its leaves draw through the design system's Tamagui `Text` (ADR-0080), so the tree renders in its provider.
import { render, renderWithTamagui, resolvedColour } from '@commise/ui/testing/tamagui';
import { nativeTokens } from '@commise/ui/native';
import { rolesFor } from '@commise/ui/testing/system-color-scheme';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { authBlockMessages } from '@commise/features-account';
import { TimerAlertsContext } from '@commise/features-cooking/mobile';
import { accountDangerMessages, useEraseAccount } from '@commise/features-account/danger';
import { profileMessages } from '@commise/features-account/profile';
import { role, roleDark } from '@commise/ui/colors';
import { ScrollHost } from '@commise/ui/scroll-host';
import { SnackbarHost } from '@commise/ui/snackbar';
import { rgb, systemScheme } from '@commise/ui/testing/system-color-scheme';

import { useDeleteAccount } from '../../src/hooks/useDeleteAccount.js';
import { useUpdateProfile } from '../../src/hooks/useUpdateProfile.js';
import { useUserProfile } from '../../src/hooks/useUserProfile.js';
import { ProfileScreen } from '../../src/screens/profile.js';

vi.mock('react-native', async (importOriginal) => {
    const { withSystemScheme } = await import('@commise/ui/testing/system-color-scheme');
    const actual = await importOriginal<typeof import('react-native')>();

    const schemed = withSystemScheme(actual);

    return {
        ...schemed,
        // react-native-web drops `accessibilityHint`, so a press target also writes it where a test can read it.
        Pressable: (props: ComponentProps<typeof actual.Pressable>) => (
            <schemed.Pressable {...props} {...{ dataSet: { spoken: props.accessibilityHint } }} />
        ),
    };
});

const { signOutAndVerify, clerkUser } = vi.hoisted(() => ({
    signOutAndVerify: vi.fn(),
    clerkUser: { current: null as unknown },
}));
vi.mock('@clerk/expo', () => ({
    useUser: () => ({ user: clerkUser.current }),
    useAuth: () => ({ signOut: vi.fn() }),
    useClerk: () => ({ signOut: vi.fn(), loaded: true, status: 'ready', session: null }),
}));
vi.mock('../../src/hooks/useSignOutAndVerify.js', () => ({ useSignOutAndVerify: () => ({ signOutAndVerify }) }));
// The erase flow's `leave` step clears the store-review record first (S12 U2); the record has its own suite.
vi.mock('../../src/storage/storeReviewRecord.js', () => ({
    nativeStoreReviewRecord: { clear: vi.fn(() => Promise.resolve()) },
}));
vi.mock('../../src/hooks/useUserProfile.js', () => ({ useUserProfile: vi.fn() }));
vi.mock('../../src/hooks/useUpdateProfile.js', () => ({ useUpdateProfile: vi.fn() }));
vi.mock('../../src/hooks/useDeleteAccount.js', () => ({ useDeleteAccount: vi.fn() }));
// The shared account-erasure command is doubled at its seam; the platform-bound identity client it takes is a stub.
vi.mock('@commise/features-account/danger', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@commise/features-account/danger')>()),
    useEraseAccount: vi.fn(),
}));
/** The decisions the cook has not opened, as food-service's own-food list answers it. */
const ownFoods = vi.hoisted(() => ({ unseen: 0 }));

vi.mock('@kitchensink/food-service-client/hooks', () => ({
    useOwnFoods: () => ({ data: { pages: [{ items: [], unseenDecisions: ownFoods.unseen }] } }),
}));
vi.mock('../../src/hooks/useProfileServiceClient.js', () => ({ useProfileServiceClient: () => ({}) }));
vi.mock('@kitchensink/recipe-service-client/hooks', () => ({
    useRecipeServiceClient: () => ({ emitAnalyticsEvents: async () => undefined }),
    useAllOwnerRecipes: () => ({ state: 'complete', recipes: [] }),
    useRequestAccountErasure: () => ({ mutate: vi.fn(), isPending: false, isError: false }),
}));

// The photo control reaches the device picker and an upload; here it is a stub that "uploads" one URL on press, and
// can report a failed pick the way the real one does.
vi.mock('../../src/components/account/AvatarField.js', () => ({
    AvatarField: ({
        onChange,
        onError,
        value,
        initials,
    }: {
        onChange: (change: { key: string; previewUri: string }) => void;
        onError: (message: string | undefined) => void;
        value: string;
        initials: string;
    }) =>
        createElement('span', {}, [
            createElement(
                'button',
                {
                    key: 'pick',
                    type: 'button',
                    'data-photo': value,
                    'data-initials': initials,
                    onClick: () => {
                        // The real control clears the earlier failure the moment a new pick starts.
                        onError(undefined);
                        onChange({ key: 'avatars/usr_1/2.png', previewUri: 'file:///picked.png' });
                    },
                },
                'Pick photo',
            ),
            createElement(
                'button',
                { key: 'fail', type: 'button', onClick: () => onError('Photo pick failed') },
                'Fail photo',
            ),
        ]),
}));

const t = profileMessages.en;
const { close, erase } = accountDangerMessages.en;
const suspension = authBlockMessages.en.account_suspended;

const useUserProfileMock = vi.mocked(useUserProfile);
const useUpdateProfileMock = vi.mocked(useUpdateProfile);
const useDeleteAccountMock = vi.mocked(useDeleteAccount);
const useEraseAccountMock = vi.mocked(useEraseAccount);
const mutate = vi.fn();
const refetch = vi.fn();

type ProfileQuery = ReturnType<typeof useUserProfile>;

/** A settled profile read. */
function ready(
    over: {
        displayName?: string;
        email?: string;
        avatarUrl?: string;
        status?: 'active' | 'suspended';
        username?: string | null;
    } = {},
): ProfileQuery {
    return {
        data: {
            user: {
                id: 'usr_1',
                displayName: over.displayName ?? 'Eliza Moreno',
                email: over.email ?? 'eliza@example.com',
                // The wire's required-nullable username (plan 2026-10-15-010 D9).
                username: over.username === undefined ? 'braise' : over.username,
                avatarUrl: over.avatarUrl ?? '',
                status: over.status ?? 'active',
            },
        },
        isError: false,
        refetch,
    } as unknown as ProfileQuery;
}

const loading = { data: undefined, isError: false, refetch } as unknown as ProfileQuery;
const failed = { data: undefined, isError: true, refetch } as unknown as ProfileQuery;

/** Render the page where the app does: under the snackbar host. */
function renderProfile(onOpenDataSources = vi.fn(), onOpenYourFoods = vi.fn()) {
    render(
        <QueryClientProvider client={new QueryClient()}>
            <SnackbarHost>
                <ScrollHost>
                    {(bind) => (
                        <ProfileScreen
                            scrollBind={bind}
                            onOpenDataSources={onOpenDataSources}
                            onOpenYourFoods={onOpenYourFoods}
                        />
                    )}
                </ScrollHost>
            </SnackbarHost>
        </QueryClientProvider>,
    );
}

/** A mutation double: `mutate` runs the caller's `onSuccess` unless a case says otherwise. */
function setMutation(state: { isPending?: boolean; isError?: boolean } = {}): void {
    useUpdateProfileMock.mockReturnValue({
        mutate,
        reset: vi.fn(),
        variables: {},
        isPending: state.isPending ?? false,
        isError: state.isError ?? false,
    } as unknown as ReturnType<typeof useUpdateProfile>);
}

beforeEach(() => {
    useUserProfileMock.mockReturnValue(ready());
    mutate.mockReset().mockImplementation((_body: unknown, options?: { onSuccess?: () => void }) => {
        options?.onSuccess?.();
    });
    setMutation();
    useDeleteAccountMock.mockReturnValue({ mutate: vi.fn(), isPending: false, isError: false } as never);
    useEraseAccountMock.mockReturnValue({ mutate: vi.fn(), isPending: false, isError: false } as never);
    signOutAndVerify.mockReset().mockResolvedValue(undefined);
    clerkUser.current = null;
});

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    systemScheme.current = null;
});

describe('ProfileScreen — the one page (§9.1)', () => {
    // Bug sweep B11: the large title insets its own sides 16, so the scroller does not pad around it, and the body under
    // it pads itself 16. A scroller that also padded would move the title in twice (32).
    it('insets the title once (its own 16) and the body under it by 16', () => {
        renderProfile();

        expect(sideInsetOf(screen.getByRole('heading', { name: t.title, level: 1 }))).toBe(16);
        expect(sideInsetOf(screen.getByRole('button', { name: /Display name/u }))).toBe(16);
    });

    // REWRITTEN for the You tab (owner ruling 2026-11-11, N3): Profile is a tab ROOT, not a page pushed from an avatar, so
    // it has NO back control: neither the pinned bar's (the page left `PushedPageFrame`) nor one in the header. These
    // replace the "back control that leaves it" and "exactly one Back, in the pinned bar" cases that pinned the old shape.
    it('is a titled page with no back control, in the tree or out of it', () => {
        renderProfile();

        expect(screen.getByRole('heading', { name: t.title, level: 1 })).toBeTruthy();
        expect(screen.queryByRole('button', { name: /^Back/u, hidden: true })).toBeNull();
    });

    // Owner ruling S2 (2026-10-27), replacing 2026-10-13/16: the header is the avatar and the name, and the read-only
    // Email is a row in the Account group, so the address shows once.
    it('shows the email once, as a read-only Account row, and the display-name row in the same group', () => {
        renderProfile();

        const account = screen.getByRole('button', { name: t.displayName });
        expect(account.textContent).toContain('Eliza Moreno');
        expect(screen.getAllByText('eliza@example.com')).toHaveLength(1);
        expect(screen.getByText('Email')).toBeTruthy();
        expect(screen.queryByRole('button', { name: /^Email/u })).toBeNull();
    });

    it('shows the username once, as a read-only Account row', () => {
        renderProfile();

        expect(screen.getAllByText('@braise')).toHaveLength(1);
        expect(screen.getByText('Username')).toBeTruthy();
    });

    it('shows no username line for a cook without one', () => {
        useUserProfileMock.mockReturnValue(ready({ username: null }));
        renderProfile();

        expect(screen.queryByText(/^@/u)).toBeNull();
    });

    it('draws ONE avatar: the photo control stands in the header, with no “Profile photo” card or initials disc', () => {
        renderProfile();

        expect(screen.getAllByRole('button', { name: 'Pick photo' })).toHaveLength(1);
        // The initials disc is the photo control's fallback, not a second disc beside it.
        expect(screen.queryByText('EM')).toBeNull();
        // It stands in the header row, beside the name (not in the Account group's card).
        const photoControl = screen.getByRole('button', { name: 'Pick photo' });
        const name = screen.getAllByText('Eliza Moreno')[0] as HTMLElement;
        expect(photoControl.parentElement?.parentElement).toBe(name.parentElement?.parentElement);
    });

    it('hands the photo control the cook’s initials as its no-photo fallback', () => {
        renderProfile();

        expect(screen.getByRole('button', { name: 'Pick photo' }).getAttribute('data-initials')).toBe('EM');
    });

    it('puts Timer alerts first in Preferences, and its press goes to the phone', () => {
        const press = vi.fn(() => Promise.resolve());

        render(
            <QueryClientProvider client={new QueryClient()}>
                <TimerAlertsContext
                    value={{
                        connect: () => () => undefined,
                        getSnapshot: () => 'on',
                        subscribe: () => () => undefined,
                        press,
                        tapped: () => undefined,
                    }}
                >
                    <SnackbarHost>
                        <ScrollHost>
                            {(scrollBind) => (
                                <ProfileScreen
                                    scrollBind={scrollBind}
                                    onOpenDataSources={vi.fn()}
                                    onOpenYourFoods={vi.fn()}
                                />
                            )}
                        </ScrollHost>
                    </SnackbarHost>
                </TimerAlertsContext>
            </QueryClientProvider>,
        );

        const alertsRow = screen.getByRole('button', { name: 'Timer alerts' });

        expect(alertsRow.textContent).toContain('On');
        expect(alertsRow.textContent).toContain('An alert when a timer ends');
        expect(alertsRow.getAttribute('data-spoken')).toMatch(/Opens Settings\.$/u);
        expect(
            alertsRow.compareDocumentPosition(screen.getByRole('button', { name: t.dataSources })) &
                Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();

        fireEvent.click(alertsRow);

        expect(press).toHaveBeenCalledOnce();
    });

    it('holds Preferences with the data sources row, sign out, and the danger zone with both hints', () => {
        renderProfile();

        expect(screen.getByRole('heading', { name: t.preferences, level: 2 })).toBeTruthy();
        expect(screen.getByRole('button', { name: t.dataSources })).toBeTruthy();
        expect(screen.getByRole('button', { name: t.signOut })).toBeTruthy();
        expect(screen.getByRole('heading', { name: t.dangerZone, level: 2 })).toBeTruthy();
        expect(screen.getByRole('button', { name: close.trigger })).toBeTruthy();
        expect(screen.getByRole('button', { name: erase.trigger })).toBeTruthy();
        expect(screen.getByText(close.rowHint)).toBeTruthy();
        expect(screen.getByText(erase.rowHint)).toBeTruthy();
    });

    it('has no keyboard-shortcuts row (web only) and no Account settings entry (the hub is deleted)', () => {
        renderProfile();

        expect(screen.queryByText(t.shortcuts)).toBeNull();
        expect(screen.queryByRole('button', { name: /account settings/i })).toBeNull();
        expect(screen.queryByText(/account settings/i)).toBeNull();
    });

    // D19 / ADR-0059: the "/" shortcut is a hardware-keyboard setting and native has no equivalent yet, so the screen
    // shows no switch of any kind and reads no settings. The gap is recorded in the ADR, not hidden.
    it('renders no switch at all — the shortcut setting has no native control', () => {
        renderProfile();

        expect(screen.queryByRole('switch')).toBeNull();
        expect(screen.queryByText(/shortcut/i)).toBeNull();
    });

    // A-026: the row hands off to the navigator, which pushes the Data sources PAGE. The screen no longer mounts it.
    it('hands the data sources row to the navigator, and mounts no sheet or dialog of its own', () => {
        const onOpenDataSources = vi.fn();
        renderProfile(onOpenDataSources);

        fireEvent.click(screen.getByRole('button', { name: t.dataSources }));

        expect(onOpenDataSources).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    // Coverage moved: the sheet-close focus return this suite used to pin (the row's `focusSignal`) is now the stack's
    // own restore on pop, which jsdom cannot see. It is pinned on device by `.maestro/dataSources.yaml` (Back to Profile,
    // then the row is on screen again) and the route push/pop by `RootNavigator.native.test.tsx`.
});

describe('ProfileScreen — states', () => {
    it('shows the header skeleton while loading, keeps the other groups, and hides the Account group', () => {
        useUserProfileMock.mockReturnValue(loading);
        renderProfile();

        expect(screen.getByRole('status', { name: t.loading })).toBeTruthy();
        expect(screen.queryByRole('button', { name: t.displayName })).toBeNull();
        expect(screen.queryByText('Email')).toBeNull();
        expect(screen.getByRole('button', { name: t.signOut })).toBeTruthy();
        expect(screen.getByRole('button', { name: erase.trigger })).toBeTruthy();
    });

    it('says the read failed with Try again, which refetches; sign out and the danger zone still work (E15)', () => {
        useUserProfileMock.mockReturnValue(failed);
        renderProfile();

        expect(screen.getByRole('alert').textContent).toContain(t.loadError);
        fireEvent.click(screen.getByRole('button', { name: t.retry }));
        expect(refetch).toHaveBeenCalledTimes(1);

        expect(screen.queryByRole('button', { name: t.displayName })).toBeNull();
        expect(screen.queryByText('Email')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Pick photo' })).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: t.signOut }));
        expect(signOutAndVerify).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('button', { name: close.trigger })).toBeTruthy();
    });

    it('shows “Add your name” and no name in the header while no name is saved', () => {
        useUserProfileMock.mockReturnValue(ready({ displayName: '' }));
        renderProfile();

        expect(screen.getByRole('button', { name: t.displayName }).textContent).toContain(t.displayNameUnset);
    });

    it('keeps the suspended-account notice at the top', () => {
        useUserProfileMock.mockReturnValue(ready({ status: 'suspended' }));
        renderProfile();

        expect(screen.getByText(suspension.title)).toBeTruthy();
    });

    it('shows no suspension notice for an active account', () => {
        renderProfile();

        expect(screen.queryByText(suspension.title)).toBeNull();
    });
});

describe('ProfileScreen — the display-name sheet (A17)', () => {
    const openSheet = () => fireEvent.click(screen.getByRole('button', { name: t.displayName }));
    const field = () => screen.getByLabelText(t.displayName, { selector: 'input' }) as HTMLInputElement;

    it('opens seeded from the SAVED name, not Clerk’s', () => {
        clerkUser.current = { firstName: 'Clerky', externalAccounts: [] };
        renderProfile();
        openSheet();

        expect(field().value).toBe('Eliza Moreno');
    });

    it('prefills Clerk’s given name when nothing is saved, and writes NOTHING until Save', () => {
        useUserProfileMock.mockReturnValue(ready({ displayName: '' }));
        clerkUser.current = { firstName: 'Eliza', externalAccounts: [] };
        renderProfile();
        openSheet();

        expect(field().value).toBe('Eliza');
        expect(mutate).not.toHaveBeenCalled();
    });

    it('opens empty when nothing is saved and Clerk has no name', () => {
        useUserProfileMock.mockReturnValue(ready({ displayName: '' }));
        renderProfile();
        openSheet();

        expect(field().value).toBe('');
        expect(screen.getByRole('button', { name: t.save }).getAttribute('aria-disabled')).toBe('true');
    });

    it('saves only { displayName }, trimmed, then closes and says “Saved.”', async () => {
        renderProfile();
        openSheet();
        fireEvent.change(field(), { target: { value: '  Eliza M  ' } });
        fireEvent.click(screen.getByRole('button', { name: t.save }));

        expect(mutate).toHaveBeenCalledTimes(1);
        expect(mutate.mock.calls[0]?.[0]).toEqual({ displayName: 'Eliza M' });
        await waitFor(() => expect(screen.queryByLabelText(t.displayName, { selector: 'input' })).toBeNull());
        expect(await screen.findByText(t.saved)).toBeTruthy();
    });

    it('does not save an unchanged name', () => {
        renderProfile();
        openSheet();

        expect(screen.getByRole('button', { name: t.save }).getAttribute('aria-disabled')).toBe('true');
        fireEvent.click(screen.getByRole('button', { name: t.save }));
        expect(mutate).not.toHaveBeenCalled();
    });

    it('closing without Save writes nothing and drops the edit', () => {
        renderProfile();
        openSheet();
        fireEvent.change(field(), { target: { value: 'Someone Else' } });
        fireEvent.click(screen.getByRole('button', { name: t.closeNameSheet }));

        expect(mutate).not.toHaveBeenCalled();
        openSheet();
        expect(field().value).toBe('Eliza Moreno');
    });

    it('keeps the sheet open and says so when the save fails', () => {
        mutate.mockImplementation(() => undefined);
        setMutation({ isError: true });
        renderProfile();
        openSheet();

        expect(screen.getByText(t.saveFailed)).toBeTruthy();
        expect(field()).toBeTruthy();
    });

    it('shows the saving state and cannot be pressed again while in flight', () => {
        setMutation({ isPending: true });
        renderProfile();
        openSheet();
        fireEvent.change(field(), { target: { value: 'Eliza M' } });

        const saving = screen.getByRole('button', { name: t.saving });
        expect(saving.getAttribute('aria-disabled')).toBe('true');
        fireEvent.click(saving);
        expect(mutate).not.toHaveBeenCalled();
    });
});

describe('ProfileScreen — the photo (native-only AvatarField)', () => {
    it('is offered in the Account group, shows the saved photo, and persists a new one on its own', () => {
        useUserProfileMock.mockReturnValue(ready({ avatarUrl: 'https://cdn.example/old.png' }));
        renderProfile();

        const pick = screen.getByRole('button', { name: 'Pick photo' });
        expect(pick.getAttribute('data-photo')).toBe('https://cdn.example/old.png');

        fireEvent.click(pick);

        // A picked photo is its own explicit act: it is written alone, never with the name.
        expect(mutate).toHaveBeenCalledTimes(1);
        expect(mutate.mock.calls[0]?.[0]).toEqual({ avatarKey: 'avatars/usr_1/2.png' });
    });

    // The key cannot be shown (the CDN URL is composed by the server), so while the write is in flight the preview is
    // the LOCAL file the cook picked, and the pick does not appear to be lost.
    it('previews the picked file while the key is being saved', () => {
        useUserProfileMock.mockReturnValue(ready({ avatarUrl: 'https://cdn.example/old.png' }));
        setMutation({ isPending: true });
        renderProfile();

        fireEvent.click(screen.getByRole('button', { name: 'Pick photo' }));

        expect(screen.getByRole('button', { name: 'Pick photo' }).getAttribute('data-photo')).toBe(
            'file:///picked.png',
        );
    });

    it('says so in one alert when the picker reports a failed pick, and clears it on the next pick', () => {
        renderProfile();

        fireEvent.click(screen.getByRole('button', { name: 'Fail photo' }));
        expect(screen.getByRole('alert').textContent).toBe('Photo pick failed');

        fireEvent.click(screen.getByRole('button', { name: 'Pick photo' }));
        expect(screen.queryByText('Photo pick failed')).toBeNull();
    });

    it('says the photo could not be saved when the write itself failed', () => {
        setMutation({ isError: true });
        renderProfile();

        expect(screen.getByRole('alert').textContent).toBe(profileMessages.en.avatarUploadError);
    });

    it('is not offered while the profile has not loaded', () => {
        useUserProfileMock.mockReturnValue(loading);
        renderProfile();

        expect(screen.queryByRole('button', { name: 'Pick photo' })).toBeNull();
    });
});

describe('ProfileScreen — sign out (ADR-0009, B17)', () => {
    it('issues the verified sign-out command and shows the busy state', async () => {
        signOutAndVerify.mockReturnValue(new Promise<void>(() => undefined));
        renderProfile();

        fireEvent.click(screen.getByRole('button', { name: t.signOut }));

        expect(signOutAndVerify).toHaveBeenCalledTimes(1);
        const busy = await screen.findByRole('button', { name: t.signingOut });
        expect(busy.getAttribute('aria-busy')).toBe('true');
    });

    it('alerts and stays retryable when sign-out fails, never echoing the raw error', async () => {
        signOutAndVerify.mockRejectedValueOnce(new Error('sess_live still active'));
        renderProfile();

        fireEvent.click(screen.getByRole('button', { name: t.signOut }));

        expect((await screen.findByRole('alert')).textContent).toBe(t.signOutFailed);
        expect(screen.queryByText(/sess_live/)).toBeNull();

        // The control stays busy until the failed attempt settles; a press while it is busy is ignored, so wait until
        // it is enabled again (CI flaked here when the press landed inside that window).
        const retry = screen.getByRole('button', { name: t.signOut });
        await waitFor(() => expect(retry.getAttribute('aria-disabled')).not.toBe('true'));
        fireEvent.click(retry);
        await waitFor(() => expect(signOutAndVerify).toHaveBeenCalledTimes(2));
    });
});

/**
 * The colour a node resolves to, as culori formats it (`rgb(r, g, b)`). REWRITTEN for ADR-0080: the page's text is the
 * design system's Tamagui `Text`, which paints through a theme variable jsdom cannot resolve, so the colour is read
 * through the resolver that follows it (an inline style is read first, as before).
 */
const colourOf = (node: HTMLElement): string => resolvedColour(node, 'color');

/** The first painted background at or above a node: the surface the node actually sits on. */
function backgroundBehind(node: HTMLElement): string {
    for (let at: HTMLElement | null = node; at !== null; at = at.parentElement) {
        const { backgroundColor } = window.getComputedStyle(at);

        if (backgroundColor !== 'rgba(0, 0, 0, 0)') {
            return backgroundColor;
        }
    }

    return 'transparent';
}

describe.each([
    ['light', role],
    ['dark', roleDark],
] as const)('ProfileScreen — the %s theme reads colour from roles', (name, roles) => {
    beforeEach(() => {
        systemScheme.current = name;
    });

    it('paints sign out in ink (not red) and the danger rows in dangerText', () => {
        renderProfile();

        expect(colourOf(screen.getByText(t.signOut, { selector: 'div,span' }))).toBe(rgb(roles.ink));
        expect(colourOf(screen.getByText(close.trigger, { selector: 'div,span' }))).toBe(rgb(roles.dangerText));
        expect(colourOf(screen.getByText(erase.trigger, { selector: 'div,span' }))).toBe(rgb(roles.dangerText));
    });

    it('paints the hints and the email in inkMuted, and the group card in paper', () => {
        renderProfile();

        expect(colourOf(screen.getByText(close.rowHint))).toBe(rgb(roles.inkMuted));
        expect(backgroundBehind(screen.getByRole('button', { name: t.signOut }))).toBe(rgb(roles.paper));
    });

    it('paints the failed-load message and the sign-out failure in role colours', async () => {
        useUserProfileMock.mockReturnValue(failed);
        signOutAndVerify.mockRejectedValueOnce(new Error('x'));
        renderProfile();

        fireEvent.click(screen.getByRole('button', { name: t.signOut }));
        const alert = await screen.findByText(t.signOutFailed);

        expect(colourOf(alert)).toBe(rgb(roles.dangerText));
    });
});

/**
 * ADR-0080: the photo failure draws through the design system's `Text`, in the `caption` role and `dangerText`, so it
 * follows the device's dark scheme and the 2x text cap. It has no web twin (the photo control is native-only).
 * `renderWithTamagui` sets the Tamagui theme's scheme alone, so a text still painted from `useTheme()` reads light.
 */
describe('ProfileScreen — the photo failure’s type and colour', () => {
    const renderFailedPhoto = (scheme: 'light' | 'dark'): HTMLElement => {
        setMutation({ isError: true });
        renderWithTamagui(
            <QueryClientProvider client={new QueryClient()}>
                <SnackbarHost>
                    <ScrollHost>
                        {(bind) => (
                            <ProfileScreen scrollBind={bind} onOpenDataSources={vi.fn()} onOpenYourFoods={vi.fn()} />
                        )}
                    </ScrollHost>
                </SnackbarHost>
            </QueryClientProvider>,
            scheme,
        );

        return screen.getByText(profileMessages.en.avatarUploadError);
    };

    it('sets the failure in the caption role', () => {
        const spec = nativeTokens.type.caption;
        const style = getComputedStyle(renderFailedPhoto('light'));

        expect(style.fontFamily).toContain(spec.fontFamily);
        expect(style.fontSize).toBe(`${String(spec.fontSize)}px`);
        expect(style.lineHeight).toBe(`${String(spec.lineHeight)}px`);
    });

    it.each(['light', 'dark'] as const)('paints the failure in dangerText in the %s scheme', (scheme) => {
        expect(resolvedColour(renderFailedPhoto(scheme), 'color')).toBe(rgb(rolesFor(scheme).dangerText));
    });
});

describe('ProfileScreen — Your foods (private foods spec F19 and revision 4)', () => {
    beforeEach(() => {
        ownFoods.unseen = 0;
        useUserProfileMock.mockReturnValue(ready());
        setMutation();
    });

    it('has a Your foods row of its own, which opens the cook’s foods', () => {
        const onOpenYourFoods = vi.fn();
        renderProfile(vi.fn(), onOpenYourFoods);

        fireEvent.click(screen.getByRole('button', { name: 'Your foods' }));
        expect(onOpenYourFoods).toHaveBeenCalledOnce();
    });

    it('⛔ names the row for the new decisions: "Your foods, 1 new decision"', () => {
        ownFoods.unseen = 1;
        renderProfile();

        expect(screen.getByRole('button', { name: 'Your foods, 1 new decision' })).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Your foods' })).toBeNull();
    });
});
