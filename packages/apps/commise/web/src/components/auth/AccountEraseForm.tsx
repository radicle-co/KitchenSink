'use client';

/**
 * @module auth/AccountEraseForm — the account ERASURE control + orchestration (web; CR-002 / U4b).
 *
 * ERASURE is the IRREVERSIBLE action: `POST /api/v1/account/erasure` permanently destroys the account and its
 * personal data. Distinct from CLOSURE (`AccountCloseForm`). This is
 * the orchestrational half of the orchestration/render split: it owns the recipe fetch (the donate-election
 * source), the erasure mutation ("Command"), and the ephemeral form state. It nests the parts of the election in the
 * pure, cross-platform `AccountEraseDialog` (`@commise/features-account/danger`). The recipe fetch is deferred until
 * the flow opens — a settings-page viewer who never erases pays for
 * no recipe list.
 *
 * The confirmation phrase sent is the viewer's typed input (guaranteed by the dialog's gate to satisfy
 * `confirmsErasurePhrase`); the server re-validates it. `publishRecipeIds` carries the donate election.
 *
 * Leaving the app after erasure goes through the app's one sign-out command,
 * `useSignOutAndLeave`. `signOut({ redirectUrl })` leaves via the
 * Next router, which re-renders the authenticated shell from a client-side payload that was resolved for a
 * session — and an account — that no longer exists; observed end-to-end, the viewer was left sitting on the
 * authenticated Home route after erasing. So the command awaits the revoke (session cookies gone) and then
 * hard-navigates to the app's public entry, where the locale root's own auth gate sends a signed-out caller to
 * the sign-in form. Nothing authenticated survives an irreversible erasure. The command also VERIFIES
 * the session actually ended before navigating (B23: a sign-out issued before clerk-js has loaded resolves
 * without revoking anything), so a fake exit lands in the failure path below instead of looking like success.
 *
 * **That exit has its own failure path (B17).** It used to be fire-and-forget, so a `signOut`/navigate failure
 * AFTER the server had already accepted the erasure was swallowed: the viewer sat on an authenticated account
 * page for an account that no longer exists, with no feedback and no idea whether the erasure had happened.
 * Now the control sees the failed attempt, closes the dialog so it cannot trap focus away from the message, and the
 * surface renders a distinct alert plus the ordinary {@link LogoutButton} as the recovery.
 * The copy is deliberately NOT the dialog's `submitError` — the erasure DID succeed, so inviting a retry of it
 * would be a lie; the only outstanding action is leaving the session.
 *
 * @pattern Orchestration half of the orchestration/render split — it owns the deferred recipe fetch and the erasure
 *     Command, and nests the election's parts in the pure cross-platform `AccountEraseDialog`. The flow hook owns the
 *     phrase gate.
 */
import { useAuth } from '@clerk/nextjs';
import { useMessages } from '@commise/i18n/react';
import { LiveRegion } from '@commise/ui/live-region';
import { ProfileRow } from '@commise/features-account/profile';
import { type ErasureSteps } from '@commise/features-account';
import {
    AccountEraseDialog,
    accountDangerMessages,
    eraseElectionParts,
    useAccountEraseControl,
    useAccountEraseFlow,
    useEraseAccount,
} from '@commise/features-account/danger';
import { isGoneError } from '@kitchensink/recipe-service-client';
import { useAllOwnerRecipes, useRequestAccountErasure } from '@kitchensink/recipe-service-client/hooks';

import { LogoutButton } from '@/components/auth/LogoutButton';
import { useSignOutAndLeave } from '@/components/auth/useSignOutAndLeave';
import { useProfileServiceClient } from '@/hooks/useProfileServiceClient';

/**
 * The mounted-while-open erasure flow: owns the recipe fetch and the web-bound steps, and hands the rest to the shared
 * `useAccountEraseFlow` (phrase, election, the sequence, which failure the dialog owns). Mounted only when the flow is
 * open (so the recipe fetch fires on demand), and always renders the dialog as `open`.
 *
 * @param props - The signed-in cook, and `onClose`, invoked on any dismissal (Cancel / Escape / backdrop).
 *
 * @componentKind orchestration
 */
function AccountEraseFlow({ cook, onClose }: { readonly cook: string; readonly onClose: () => void }) {
    const { signOutAndLeave } = useSignOutAndLeave();
    const recipes = useAllOwnerRecipes();
    const erasure = useRequestAccountErasure();

    /**
     * The ACCOUNT-level erasure — the second half of the flow, and the half that was missing. The recipe
     * mutation above erases RECIPES and reaches no other service; this is what erases the identity row,
     * deletes the Clerk account and fans the erasure out to food. See `useEraseAccount`.
     */
    const accountErasure = useEraseAccount(useProfileServiceClient());

    /**
     * Recipes -> account -> sign-out, as `useErasureSequence` runs them inside the shared flow, so the sequence finishes
     * even if this flow unmounts mid-way (browser Back, a route change). The last step is `signOutAndLeave`, which keeps
     * ADR-0009's verified post-condition.
     */
    const steps: ErasureSteps = {
        eraseRecipes: erasure.mutateAsync,
        eraseAccount: accountErasure.mutateAsync,
        leave: signOutAndLeave,
        recipesAlreadyErased: isGoneError,
    };

    const { election, selectedRecipeIds, onToggleRecipe, ...dialog } = useAccountEraseFlow({
        cook,
        recipes,
        steps,
        onCancel: onClose,
    });

    return (
        <AccountEraseDialog {...dialog}>
            {eraseElectionParts({ election, selectedRecipeIds, onToggleRecipe })}
        </AccountEraseDialog>
    );
}

/**
 * The erase row, its dialog and the message of a failed sign-out, anew for each cook (ADR-0054): what reads a cook's
 * erasure attempts is not told when only the cook changes.
 *
 * @componentKind orchestration
 */
export function AccountEraseForm() {
    const { userId } = useAuth();

    return <EraseZoneOfCook key={userId ?? ''} />;
}

/**
 * The erase controls, for as long as one cook is signed in.
 *
 * @componentKind orchestration
 */
function EraseZoneOfCook() {
    const { erase } = useMessages(accountDangerMessages);
    const { userId } = useAuth();
    const cook = userId ?? undefined;
    const control = useAccountEraseControl(cook);

    return (
        <>
            <ProfileRow label={erase.trigger} hint={erase.rowHint} tone="danger" chevron onPress={control.openDialog} />
            {control.open && cook !== undefined ? <AccountEraseFlow cook={cook} onClose={control.closeDialog} /> : null}
            {/* Mounted before there is anything to say, because a live region speaks a change of its text. */}
            <LiveRegion
                politeness="assertive"
                occurrence={control.exitFailures}
                className="block px-4 pb-3 text-meta text-danger-text"
            >
                {control.exitFailures > 0 ? erase.signOutFailed : ''}
            </LiveRegion>
            {control.exitFailures > 0 ? <LogoutButton /> : null}
        </>
    );
}
