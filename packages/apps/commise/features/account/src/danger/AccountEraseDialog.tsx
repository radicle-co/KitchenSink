/**
 * @module @commise/features-account/danger/AccountEraseDialog — the WEB account-erasure dialog (CR-002 / U4b).
 *
 * A controlled `Dialog` built on `@radix-ui/react-dialog` — Radix owns focus-trapping, Escape-to-dismiss,
 * backdrop-click dismiss, and the `role="dialog"` + `aria-labelledby`/`aria-describedby` wiring from its
 * `Title`/`Description` parts, so this leaf only supplies the Commise visual language, the donate election,
 * and the phrase gate. `onOpenChange(false)` (Escape + backdrop) maps onto the same `onCancel` the explicit
 * Cancel button uses — one exit path, not two.
 *
 * The confirm action is enabled ONLY when {@link confirmsErasurePhrase} accepts the typed phrase and no
 * submit is in flight — the SAME predicate the native leaf uses, so the two platforms gate identically and
 * neither can enable a confirmation the server would `400`.
 *
 * The frame and type roles are the Close dialog's (`@commise/ui` `ConfirmDialog`): a `rounded-lg` `paper-overlay`
 * panel, a `section-title` title, a `body` / `inkMuted` description, the design-system `Input` and buttons. The
 * warning is not painted red end to end; a `dangerText` glyph stands beside it, and its words already say
 * "permanently" and "cannot be undone", so colour is never the only cue (`buildSpec.md` §10). It stays a Radix
 * `Dialog`, not the `AlertDialog` under `ConfirmDialog`, because it holds a form (the donate election and the phrase).
 *
 * The foot (the buttons, with the busy line and the error line above them) is the scroller's last child, always. It is
 * `sticky` at the bottom while the buttons are at most half of the dialog, and scrolls with the body when they are
 * taller, so at a low window the phrase field can still be brought whole into view (`compactHeightLayout.md` §3.2). The
 * rule reads the buttons, not the error line, so a refused press never unpins the foot. The scroller opts out of scroll
 * anchoring: else the browser holds the buttons still when the error line appears above them, and on a window about 150
 * px high the whole line is pushed out of view.
 *
 * @pattern Adapter over `@radix-ui/react-dialog` for the modal semantics, around a Specification —
 *     `confirmsErasurePhrase` — that is the whole gate on the destructive confirm.
 * @pattern The `recipesLoading` / `recipesError` booleans are DISPLAY DERIVATION of one donate-election slot, not a
 *     behaviour switch: every branch renders the same dialog with the same phrase gate and the same actions, so §11
 *     is satisfied without lifting them to the orchestration layer.
 */
import { Button } from '@commise/ui/button';
import { DialogActions } from '@commise/ui/dialog-actions';
import { Icon } from '@commise/ui/icon';
import { FieldLabel, Input } from '@commise/ui/input';
import { surfaceToneClass } from '@commise/ui/surface-tone';
import { usePinnedFooter } from '@commise/ui/pinned-footer';
import { useRenderedHeight } from '@commise/ui/rendered-height';
import { WindowScope } from '@commise/ui/window-scope';
import * as Dialog from '@radix-ui/react-dialog';
import { useState, type FC, type ReactNode } from 'react';

import { ACCOUNT_ERASURE_CONFIRMATION_PHRASE, confirmsErasurePhrase } from '../erasure.js';
import { useMessages } from '@commise/i18n/react';
import { accountDangerMessages } from './messages.js';
import type { AccountEraseDialogProps } from './model.js';

/** The dialog's box, in pieces so no line runs past 120 characters. */
const CONTENT_CLASS = [
    'fixed left-1/2 top-1/2 z-50 flex max-h-[85vh] w-[calc(100%-2rem)] max-w-lg',
    '-translate-x-1/2 -translate-y-1/2 flex-col rounded-lg',
    surfaceToneClass('paperOverlay'),
    'shadow-lg',
].join(' ');

/** The foot: the last item of the scroller, opaque so the text passes under it while it is pinned. */
const FOOT_CLASS = ['flex shrink-0 flex-col', surfaceToneClass('paperOverlay')].join(' ');

/**
 * The account-erasure dialog, web leaf.
 *
 * @componentKind render
 */
export const AccountEraseDialog: FC<AccountEraseDialogProps> = ({
    open,
    donatableRecipes,
    blockedRecipes = [],
    recipesLoading = false,
    recipesError = false,
    selectedRecipeIds,
    onToggleRecipe,
    phrase,
    onPhraseChange,
    submitting = false,
    submitError = false,
    onConfirm,
    onCancel,
}) => {
    const { erase } = useMessages(accountDangerMessages);
    const canConfirm = confirmsErasurePhrase(phrase) && !submitting;
    const selected = new Set(selectedRecipeIds);
    // The foot is the scroller's last item. It is `sticky` at the scroller's bottom while the buttons are at most half
    // of the dialog, and scrolls with the body when they are taller (`docs/design/compactHeightLayout.md` §3.2). Only
    // the buttons are measured, so a refused press, which adds an error line, never unpins it. The foot's whole height
    // is the snackbar's lift and the scroll padding while pinned, so neither Cancel nor Erase is covered.
    const { unpinned, frameRef, footerRef } = usePinnedFooter({ top: 'none' });
    const [foot, setFoot] = useState<HTMLElement | null>(null);
    const footHeight = useRenderedHeight(foot, 0);

    let donateBody: ReactNode;

    if (recipesLoading) {
        donateBody = (
            <p role="status" className="text-meta text-ink-muted">
                {erase.recipesLoadingLabel}
            </p>
        );
    } else if (recipesError) {
        donateBody = <p className="text-meta text-ink-muted">{erase.recipesError}</p>;
    } else if (donatableRecipes.length === 0) {
        donateBody = <p className="text-meta text-ink-muted">{erase.donateEmpty}</p>;
    } else {
        donateBody = (
            <ul className="flex flex-col gap-1">
                {donatableRecipes.map((recipe) => (
                    <li key={recipe.id}>
                        <label className="flex items-center gap-2 text-body text-ink">
                            <input
                                type="checkbox"
                                checked={selected.has(recipe.id)}
                                onChange={() => {
                                    onToggleRecipe(recipe.id);
                                }}
                            />
                            {recipe.title}
                        </label>
                    </li>
                ))}
            </ul>
        );
    }

    return (
        // ⛔ No dismissal while `submitting`: the caller's erasure is still in flight, and dismissing unmounts the
        // caller that finishes it.
        <Dialog.Root open={open} onOpenChange={(next) => (next || submitting ? undefined : onCancel())}>
            <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-50 bg-scrim" />
                <Dialog.Content ref={frameRef} className={CONTENT_CLASS}>
                    {/* The dialog does not scroll itself, so the snackbar's outlet, which is absolute in it, stays
                        put while this box scrolls. */}
                    <WindowScope footHeight={unpinned ? undefined : footHeight}>
                        <div
                            className="flex min-h-0 flex-col overflow-y-auto rounded-lg [overflow-anchor:none]"
                            style={unpinned ? undefined : { scrollPaddingBottom: `${String(footHeight)}px` }}
                        >
                            <div className="flex shrink-0 flex-col gap-4 px-6 pb-3 pt-6">
                                <Dialog.Title className="text-section-title text-ink">{erase.title}</Dialog.Title>
                                <div className="flex items-start gap-2">
                                    <span aria-hidden="true" className="mt-0.5 shrink-0 text-danger-text">
                                        <Icon name="triangleAlert" size={20} />
                                    </span>
                                    <Dialog.Description className="text-body text-ink-muted">
                                        {erase.warning}
                                    </Dialog.Description>
                                </div>
                                <p className="text-body text-ink-muted">{erase.distinction}</p>

                                <section aria-labelledby="erase-donate-heading" className="flex flex-col gap-2">
                                    <h3 id="erase-donate-heading" className="text-label text-ink">
                                        {erase.donateHeading}
                                    </h3>
                                    <p className="text-meta text-ink-muted">{erase.donateHelp}</p>
                                    {donateBody}
                                </section>

                                {blockedRecipes.length === 0 ? null : (
                                    <section aria-labelledby="erase-blocked-heading" className="flex flex-col gap-2">
                                        <h4 id="erase-blocked-heading" className="text-label text-ink">
                                            {erase.privateFoodsHeading}
                                        </h4>
                                        <p className="text-meta text-ink-muted">{erase.privateFoodsHelp}</p>
                                        <ul className="flex flex-col gap-1">
                                            {blockedRecipes.map((recipe) => (
                                                <li key={recipe.id} className="text-meta text-ink">
                                                    {recipe.title}
                                                </li>
                                            ))}
                                        </ul>
                                    </section>
                                )}

                                <div className="flex flex-col gap-2">
                                    <FieldLabel forId="erase-phrase" label={erase.phraseLabel} />
                                    <p id="erase-phrase-prompt" className="text-meta text-ink-muted">
                                        {erase.phrasePrompt.replace('{phrase}', ACCOUNT_ERASURE_CONFIRMATION_PHRASE)}
                                    </p>
                                    <Input
                                        id="erase-phrase"
                                        value={phrase}
                                        onChangeText={onPhraseChange}
                                        describedBy="erase-phrase-prompt"
                                        autoComplete="off"
                                    />
                                </div>
                            </div>
                            <div
                                ref={setFoot}

                                className={`${FOOT_CLASS}${unpinned ? '' : ' sticky bottom-0'}`}
                            >
                                {submitting ? (
                                    <p className="px-6 pt-2 text-meta text-ink-muted">{erase.busyLabel}</p>
                                ) : null}
                                {submitError && !submitting ? (
                                    <p role="alert" className="px-6 pt-2 text-meta text-danger-text">
                                        {erase.error}
                                    </p>
                                ) : null}
                                <div ref={footerRef} className="px-6 pb-6 pt-2">
                                    <DialogActions sideBySideFrom={400}>
                                        <Button
                                            variant="secondary"
                                            icon="x"
                                            width="fill"
                                            disabled={submitting}
                                            onPress={onCancel}
                                        >
                                            {erase.cancel}
                                        </Button>
                                        <Button
                                            variant="destructive"
                                            tone="confirm"
                                            icon="trash"
                                            width="fill"
                                            busy={submitting}
                                            disabled={!canConfirm}
                                            onPress={onConfirm}
                                        >
                                            {erase.confirm}
                                        </Button>
                                    </DialogActions>
                                </div>
                            </div>
                        </div>
                    </WindowScope>
                </Dialog.Content>
            </Dialog.Portal>
        </Dialog.Root>
    );
};
