'use client';

/**
 * @module @commise/features-recipes — web Pull-Updates preview dialog (W5 Task 10, C2 / FR-011).
 *
 * Render (pure props → JSX) version of the collection-view wireframe's "Pull Updates Preview
 * Dialog". Built on the house **Radix `Dialog`** (mirrors `PhotoCarousel`'s lightbox usage, B6/CR-003):
 * Radix owns the focus trap, Escape-to-dismiss, and background inert, so this component hand-rolls none of
 * that (no `role="dialog"` div). `open` is driven entirely by the caller — `onOpenChange` maps Radix's own
 * close paths (Escape, backdrop click) onto the same `onCancel` the explicit Cancel control uses, so there
 * is exactly ONE exit path, not two.
 *
 * Focus-return is handled explicitly, NOT left to Radix's default: `Dialog.Content`'s built-in
 * `onCloseAutoFocus` only restores focus to an OWNED `Dialog.Trigger` (`DialogContentModal` unconditionally
 * `preventDefault()`s FocusScope's own restore-to-previous-element behavior and focuses
 * `context.triggerRef.current` instead — see `@radix-ui/react-dialog`'s `DialogContentModal`). This dialog
 * is opened by a sibling control (the collection-actions "Pull Updates" button, wired in W5 Task 12), not
 * an owned `Dialog.Trigger`, so that default silently focuses nothing. `useReturnFocusOnClose`
 * (`@commise/ui/dialog-focus`) owns the repair for every surface in this position: it snapshots
 * `document.activeElement` at the render where `open` flips true — BEFORE `Dialog.Content` (and its
 * autofocus-on-mount) ever commits — and returns the `onCloseAutoFocus` handler that restores it,
 * `preventDefault()`ing Radix's own no-op default so there is one focus-restore path, not a silently-losing
 * second one. Its module doc carries the rest, including why the edge latch must not be a ref.
 *
 * A snackbar shown while it is open is drawn inside it (`WindowScope`), 16 above the action row.
 *
 * The Cancel and Pull actions sit in the design-system `DialogActions`, which stacks them full width on a phone, Pull on
 * top, so the pair cannot overflow a 320 px dialog.
 *
 * A discriminated three-way state (mutually exclusive, matching {@link PullUpdatesDialogProps}'s JSDoc):
 * (1) a `role="status"` progress affordance while `isLoadingPreview`, or before any `diff` has arrived; (2)
 * a `role="alert"` for a failed preview/commit — `'drift'` (409, the previewed diff went stale) is
 * deliberately NOT a dead end: the counts are hidden (they're no longer trustworthy) but Cancel/Escape
 * still close the dialog, so the composing container (W5 Task 12) can re-run the preview; (3) the loaded
 * `diff` — added/removed/unchanged COUNTS only (this block never resolves recipe titles, it only received
 * ids), the "not overwritten" note, and the count-templated Pull action, disabled while `isCommitting` or
 * when there is nothing to add.
 *
 * @pattern Adapter over the house Radix `Dialog` — Radix owns the focus trap, Escape-to-dismiss and background inert;
 *     `open` is the caller's, so this leaf stays a controlled `props → JSX` render.
 */
import { useMessages } from '@commise/i18n/react';
import { Button, buttonSurfaceClass } from '@commise/ui/button';
import { DialogActions, dialogActionSlotClass } from '@commise/ui/dialog-actions';
import { useReturnFocusOnClose } from '@commise/ui/dialog-focus';
import { Icon } from '@commise/ui/icon';
import { useRenderedHeight } from '@commise/ui/rendered-height';
import { WindowScope } from '@commise/ui/window-scope';
import { surfaceToneClass } from '@commise/ui/surface-tone';
import * as Dialog from '@radix-ui/react-dialog';
import { useState, type FC } from 'react';

import { fillTemplate } from '@commise/i18n';
import { collectionMessages } from './messages.js';
import { bylineMessages } from '../byline/messages.js';
import { sourceOwnerBylineText } from './sourceOwnerByline.js';
import type { PullUpdatesDialogProps } from './model.js';

/**
 * The width of the action row from which Cancel and Pull sit side by side: "Cancel" and "Pull 1000 Recipes" at +35% for
 * a translation, measured at about 407 px (see `DialogActionsSideBySideFrom`). A phone stacks them, Pull on top.
 */
const SIDE_BY_SIDE_FROM = 440;

/** The dialog's box, in pieces so no line runs past 120 characters. */
const CONTENT_CLASS = [
    'fixed left-1/2 top-1/2 z-50 flex w-full max-w-lg -translate-x-1/2 -translate-y-1/2',
    'flex-col gap-4 rounded-xl',
    surfaceToneClass('paper'),
    'px-6 pt-6 shadow-lg',
].join(' ');

/**
 * @componentKind render
 */
export const PullUpdatesDialog: FC<PullUpdatesDialogProps> = ({
    open,
    diff,
    isLoadingPreview,
    isCommitting,
    error,
    sourceOwnerDisplayName,
    sourceOwnerUsername,
    sourceCollectionName,
    onCancel,
    onConfirm,
}) => {
    const { pull } = useMessages(collectionMessages);
    const bylineCopy = useMessages(bylineMessages);

    // Snapshot whatever had focus right before this dialog opened, and restore it on close — see the module
    // doc. The edge guard is inside the hook, so a preview/commit state change cannot re-snapshot.
    const onCloseAutoFocus = useReturnFocusOnClose(open);

    // The action row and the dialog's bottom padding under it are the snackbar's foot: it sits 16 above the buttons.
    const [foot, setFoot] = useState<HTMLElement | null>(null);
    const footHeight = useRenderedHeight(foot, 0);

    const owner = sourceOwnerBylineText(
        {
            ...(sourceOwnerUsername === undefined ? {} : { sourceOwnerUsername }),
            ...(sourceOwnerDisplayName === undefined ? {} : { sourceOwnerDisplayName }),
        },
        bylineCopy,
        'standalone',
    );
    const attribution =
        owner !== undefined && sourceCollectionName !== undefined
            ? fillTemplate(pull.attribution, { byline: owner, name: sourceCollectionName })
            : sourceCollectionName !== undefined
              ? fillTemplate(pull.attributionNoHandle, { name: sourceCollectionName })
              : undefined;

    // Never trust an in-flight or stale diff: loading always wins, and no diff at all reads as "still
    // loading" rather than risking a misleading zero-count flash before the first preview resolves.
    const showLoading = isLoadingPreview || (diff === undefined && error === undefined);
    const showDiff = !showLoading && error === undefined && diff !== undefined;

    return (
        <Dialog.Root open={open} onOpenChange={(next) => !next && onCancel()}>
            <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-50 bg-scrim" />
                <Dialog.Content onCloseAutoFocus={onCloseAutoFocus} className={CONTENT_CLASS}>
                    <WindowScope footHeight={footHeight}>
                        <div className="flex flex-col gap-1">
                            <Dialog.Title className="text-section-title text-ink">{pull.title}</Dialog.Title>
                            {attribution === undefined ? null : (
                                <p className="text-body-sm text-ink-muted">{attribution}</p>
                            )}
                        </div>

                        {showLoading ? (
                            <p role="status" aria-label={pull.loadingLabel} className="text-body-md text-ink-muted">
                                {pull.loadingLabel}
                            </p>
                        ) : null}

                        {!showLoading && error !== undefined ? (
                            <p role="alert" className="text-body-md text-danger-text">
                                {error === 'drift' ? pull.driftMessage : pull.genericErrorMessage}
                            </p>
                        ) : null}

                        {showDiff ? (
                            <div className="flex flex-col gap-2 text-body-md text-ink-muted">
                                <p>{fillTemplate(pull.addedCount, { count: diff.added.length })}</p>
                                <p>{fillTemplate(pull.removedCount, { count: diff.removed.length })}</p>
                                <p>{fillTemplate(pull.unchangedCount, { count: diff.unchanged.length })}</p>
                                <p className="text-body-sm italic">{pull.ownMembersNote}</p>
                                {diff.added.length === 0 ? <p>{pull.upToDate}</p> : null}
                            </div>
                        ) : null}

                        <div ref={setFoot} className="pb-6">
                            <DialogActions sideBySideFrom={SIDE_BY_SIDE_FROM}>
                                {/* A Radix slot, so it wears the Button surface rather than being one: the
                                    ConfirmDialog's Keep, `x` included. It has no `width` prop, so it takes the row's
                                    fill class. */}
                                <Dialog.Close
                                    className={`${buttonSurfaceClass('secondary')} ${dialogActionSlotClass(SIDE_BY_SIDE_FROM)}`}
                                >
                                    <Icon name="x" size={20} />
                                    {pull.cancel}
                                </Dialog.Close>
                                {showDiff ? (
                                    // Busy keeps focus on the control just pressed (the Button's `busy`); nothing to
                                    // pull is a rule the press did not cause, so it disables natively.
                                    <Button
                                        icon="check"
                                        busy={isCommitting}
                                        disabled={diff.added.length === 0}
                                        width="fill"
                                        onPress={onConfirm}
                                    >
                                        {fillTemplate(pull.confirm, { count: diff.added.length })}
                                    </Button>
                                ) : null}
                            </DialogActions>
                        </div>
                    </WindowScope>
                </Dialog.Content>
            </Dialog.Portal>
        </Dialog.Root>
    );
};
