'use client';

/**
 * @module @commise/features-recipes — web version preview modal (W6 Task 3 / FR-007b).
 *
 * Version of the wireframe's "Version Preview Modal": a past version's
 * full content plus a "changed from current" summary. Built on the house **Radix `Dialog`**, MIRRORING
 * `PullUpdatesDialog.tsx` (W5 Task 10, C2 / FR-011) structurally and behaviourally — Radix owns the focus
 * trap, Escape-to-dismiss, and background inert; `open` is driven entirely by the caller and `onOpenChange`
 * maps every Radix close path onto the same `onCancel` the explicit "Keep current version" control uses, so
 * there is exactly ONE exit path, not two.
 *
 * Focus-return is handled explicitly, NOT left to Radix's default, for the SAME reason `PullUpdatesDialog`
 * does it: this dialog is opened by a sibling control (the version list's "Preview" row action, W6 Task 5),
 * not an owned `Dialog.Trigger`, so Radix's built-in `onCloseAutoFocus` (which only restores an OWNED
 * trigger — see `DialogContentModal` in `@radix-ui/react-dialog`) would silently focus nothing.
 * `triggerRef` captures `document.activeElement` at the render where `open` flips true — BEFORE
 * `Dialog.Content` (and its autofocus-on-mount) ever commits — and `onCloseAutoFocus` restores it,
 * `preventDefault()`ing Radix's own no-op default.
 *
 * The order, top to bottom: the title; the load state or load error, then the restore error (an error about the cook's
 * last press comes first); the "Changed from current" line, pinned; the recipe body, the ONLY part that scrolls; the
 * two actions, pinned under it through the design-system `DialogActions`, which stacks them full width on a narrow
 * dialog. The native leaf has the same order.
 *
 * Past half the dialog (large text on a short phone) the pinned top and the actions would leave the body a sliver, so the
 * actions become the last item of the scroller (`usePinnedFooter`); the title, errors and summary stay pinned.
 *
 * A discriminated three-way state (mutually exclusive, matching {@link VersionPreviewModalProps}'s JSDoc):
 * (1) a `role="status"` progress affordance while `isLoading`; (2) a `role="alert"` for a failed lookup —
 * either an explicit `error` or, per B21, nothing pending and still no `version` — deliberately NOT a dead
 * end: "Keep current version" still closes the modal, so the composing container (W6 Task 5) can retry;
 * (3) the loaded `version` — the snapshot's title,
 * description, servings, prep/cook/total time, and ingredient lines (calorie chip only when the line carries
 * a `userCalories` override — never fabricated), plus the "Changed from current" summary when
 * `diffFromCurrent` was supplied, and the count-templated Restore action.
 *
 * A snackbar shown while it is open is drawn inside it (`WindowScope`), 16 above the pinned actions: the actions' box
 * carries the dialog's bottom padding, so its height is the whole foot.
 *
 * @pattern Adapter over the house Radix `Dialog`, mirroring `PullUpdatesDialog.tsx` structurally and behaviourally —
 *     `open` is the caller's.
 * @pattern Specification — `usePinnedFooter` decides whether the actions are pinned or the last item in the body
 */
import { fillTemplate } from '@commise/i18n';
import { Button, buttonSurfaceClass } from '@commise/ui/button';
import { useMessages } from '@commise/i18n/react';
import { DialogActions, dialogActionSlotClass } from '@commise/ui/dialog-actions';
import { useReturnFocusOnClose } from '@commise/ui/dialog-focus';
import { Icon } from '@commise/ui/icon';
import { usePinnedFooter } from '@commise/ui/pinned-footer';
import { VariantPartsLine } from '@commise/ui/variant-parts-line';
import { surfaceToneClass } from '@commise/ui/surface-tone';
import { WindowScope } from '@commise/ui/window-scope';
import * as Dialog from '@radix-ui/react-dialog';
import { type FC } from 'react';

import { formatDurationMinutes } from '../list/model.js';
import { recipeMessages } from '../messages.js';
import { recipeVersionMessages } from './messages.js';
import { AmountText } from '../format/AmountText.js';
import { previewRestoreErrorMessage, unrestorablePositionsFor } from './history.js';
import {
    type VersionPreviewModalProps,
    formatChangedFromCurrent,
    toVersionPreviewIngredientLines,
    toVersionPreviewSteps,
} from './preview.js';

/**
 * The width of the action row from which Keep and Restore sit side by side: the longest label pair in the product
 * ("Keep current version", "Restore this version") at +35% for a translation, measured at about 578 px (see
 * `DialogActionsSideBySideFrom`). Every phone stacks; the dialog at `md` (a 624 px content box) sits in a row.
 */
const SIDE_BY_SIDE_FROM = 600;

/** The dialog's box, in pieces so no line runs past 120 characters. Its bottom padding is the actions' own. */
const CONTENT_CLASS = [
    'fixed left-1/2 top-1/2 z-50 flex max-h-[85vh] w-full max-w-[calc(100%-2rem)]',
    '-translate-x-1/2 -translate-y-1/2 flex-col gap-4 rounded-xl',
    surfaceToneClass('paper'),
    'px-6 pt-6 shadow-lg md:max-w-2xl',
].join(' ');

/**
 * @componentKind orchestration
 */
export const VersionPreviewModal: FC<VersionPreviewModalProps> = ({
    open,
    version,
    isLoading,
    error,
    diffFromCurrent,
    onCancel,
    onRestore,
    isRestoring = false,
    locale,
    restoreError,
}) => {
    const { preview, conflict, versionList } = useMessages(recipeVersionMessages);
    const { ingredientLineName } = useMessages(recipeMessages);

    // Snapshot whatever had focus right before this dialog opened, and restore it on close — see module docs
    // and `@commise/ui/dialog-focus`; the false→true edge guard lives inside the hook.
    const onCloseAutoFocus = useReturnFocusOnClose(open);

    // Past half the dialog, the pinned top and the actions leave the recipe a sliver (large text, a short phone), so the
    // actions drop into the end of the scroller. The title, errors and summary stay pinned; Esc and Keep still close.
    const { unpinned, footerHeight, frameRef, topRef, footerRef } = usePinnedFooter();

    // Loading always wins — a fetch that is genuinely in flight must not read as broken on first paint. Once
    // NOTHING is pending, though, having no version to show IS a failure (B21): this used to read "still
    // loading" whenever `version` was absent, so a caller that had settled with nothing — the shape a preview
    // target missing from the loaded history produces — was stranded on a spinner the modal had no state to
    // escape into. `error` is now one of TWO ways to reach the failure affordance, not the only one.
    const showLoading = isLoading;
    const showError = !showLoading && (error === true || version === undefined);
    const showContent = !showLoading && !showError && version !== undefined;
    const restoreErrorText =
        version === undefined
            ? undefined
            : previewRestoreErrorMessage(restoreError, version.versionNumber, versionList, preview);

    const title =
        version !== undefined
            ? fillTemplate(preview.title, { version: version.versionNumber, title: version.snapshot.title })
            : preview.titleLoading;

    const actions = (
        <div ref={footerRef} className="pb-6">
            <DialogActions sideBySideFrom={SIDE_BY_SIDE_FROM}>
                {/* A Radix slot, so it wears the Button surface rather than being one: the ConfirmDialog's Keep, `x` included. It has no `width` prop, so it takes the row's fill class. */}
                <Dialog.Close
                    className={`${buttonSurfaceClass('secondary')} ${dialogActionSlotClass(SIDE_BY_SIDE_FROM)}`}
                >
                    <Icon name="x" size={20} />
                    {preview.keepCurrent}
                </Dialog.Close>
                {showContent && version !== undefined && (
                    <Button
                        icon="rotateCcw"
                        busy={isRestoring}
                        width="fill"
                        onPress={() => onRestore(version.versionNumber)}
                    >
                        {isRestoring ? preview.restoringThis : preview.restoreThis}
                    </Button>
                )}
            </DialogActions>
        </div>
    );
    // Only a loaded body has a scroller to drop into.
    const actionsInBody = unpinned && showContent;

    // The snackbar sits 16 above the pinned actions: their box, which carries the padding under the buttons, is the
    // foot. Once they drop into the scroller there is nothing pinned to clear, so it sits 16 above the dialog's foot.
    const footHeight = actionsInBody ? undefined : footerHeight;

    return (
        <Dialog.Root open={open} onOpenChange={(next) => !next && onCancel()}>
            <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-50 bg-scrim" />
                <Dialog.Content ref={frameRef} onCloseAutoFocus={onCloseAutoFocus} className={CONTENT_CLASS}>
                    <WindowScope footHeight={footHeight}>
                        <div ref={topRef} className="flex flex-col gap-4">
                            <Dialog.Title className="text-section-title text-ink">{title}</Dialog.Title>

                            {showLoading ? (
                                <p role="status" aria-label={preview.loading} className="text-body-md text-ink-muted">
                                    {preview.loading}
                                </p>
                            ) : null}

                            {showError ? (
                                <p role="alert" className="text-body-md text-danger-text">
                                    {preview.error}
                                </p>
                            ) : null}

                            {/* A failed restore of THIS version, shown where the cook pressed Restore rather than only
                                in the list behind the dialog (`namelessLineCopy.md` §5). */}
                            {restoreErrorText === undefined ? null : (
                                <p
                                    role="alert"
                                    className="rounded-lg bg-danger/10 px-4 py-3 text-body-sm text-danger-text"
                                >
                                    {restoreErrorText}
                                </p>
                            )}

                            {/* Pinned above the body, never scrolled away: it answers the one question a cook opens a
                                preview with, what a restore changes. */}
                            {showContent && diffFromCurrent !== undefined ? (
                                <p className="text-body-sm italic text-ink-muted">
                                    {formatChangedFromCurrent(diffFromCurrent, preview, conflict, locale)}
                                </p>
                            ) : null}
                        </div>

                        {showContent ? (
                            // The only part that scrolls: the dialog is capped at 85vh, so a long recipe scrolls here
                            // while the title, the summary and the actions stay on screen.
                            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
                                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-body-md text-ink">
                                    <dt className="font-medium text-ink-muted">{conflict.titleLabel}</dt>
                                    <dd>{version.snapshot.title}</dd>
                                    <dt className="font-medium text-ink-muted">{conflict.descriptionLabel}</dt>
                                    <dd>{version.snapshot.description}</dd>
                                    <dt className="font-medium text-ink-muted">{conflict.servingsLabel}</dt>
                                    <dd>{version.snapshot.servings}</dd>
                                    <dt className="font-medium text-ink-muted">{conflict.prepLabel}</dt>
                                    <dd>{formatDurationMinutes(version.snapshot.prepTimeMinutes, conflict.minutes)}</dd>
                                    <dt className="font-medium text-ink-muted">{conflict.cookLabel}</dt>
                                    <dd>{formatDurationMinutes(version.snapshot.cookTimeMinutes, conflict.minutes)}</dd>
                                    <dt className="font-medium text-ink-muted">{conflict.totalLabel}</dt>
                                    <dd>
                                        {formatDurationMinutes(
                                            version.snapshot.prepTimeMinutes + version.snapshot.cookTimeMinutes,
                                            conflict.minutes,
                                        )}
                                    </dd>
                                </dl>

                                <div className="flex flex-col gap-2">
                                    <h3 className="font-display text-body-md font-semibold text-ink">
                                        {fillTemplate(preview.ingredientsHeading, { version: version.versionNumber })}
                                    </h3>
                                    <ul className="flex flex-col divide-y divide-line-divider rounded-lg bg-surface-muted p-2">
                                        {toVersionPreviewIngredientLines(
                                            version.snapshot.ingredients,
                                            preview,
                                            locale,
                                            ingredientLineName,
                                            unrestorablePositionsFor(restoreError, version.versionNumber),
                                        ).map((line) => (
                                            <li
                                                key={line.key}
                                                className="flex items-center justify-between gap-3 px-3 py-2 text-body-sm text-ink"
                                            >
                                                {/* The line text yields the width (and breaks); the calorie
                                                    chip never shrinks. Parity with the native leaf's
                                                    `flexShrink` pair — see `VersionPreviewModal.native.tsx`. */}
                                                <span className="min-w-0 break-words">
                                                    <AmountText text={line.text} />
                                                    {/* Curated U15 (§S1): a variant-bound line's dotted line, on a
                                                    line of its own under the line it belongs to. */}
                                                    {line.variantParts !== undefined && (
                                                        <span className="mt-1 block">
                                                            <VariantPartsLine
                                                                parts={line.variantParts}
                                                                tone="secondary"
                                                            />
                                                        </span>
                                                    )}
                                                    {/* Words, never colour alone: the refused restore named this
                                                        line. Plain text in the line, so it is read with it, and
                                                        last, because it is about the whole line, details too. */}
                                                    {line.cannotRestore !== undefined && (
                                                        <>
                                                            {' '}
                                                            <span className="font-medium text-danger-text">
                                                                {line.cannotRestore}
                                                            </span>
                                                        </>
                                                    )}
                                                </span>
                                                {line.calories !== undefined && (
                                                    <span className="shrink-0 text-ink-muted">{line.calories}</span>
                                                )}
                                            </li>
                                        ))}
                                    </ul>
                                </div>

                                {version.snapshot.steps.length > 0 && (
                                    <div className="flex flex-col gap-2">
                                        <h3 className="font-display text-body-md font-semibold text-ink">
                                            {fillTemplate(preview.stepsHeading, { version: version.versionNumber })}
                                        </h3>
                                        <ol className="flex flex-col gap-2 rounded-lg bg-surface-muted p-3">
                                            {toVersionPreviewSteps(version.snapshot.steps).map((step) => (
                                                <li key={step.key} className="flex gap-2 text-body-sm text-ink">
                                                    <span className="shrink-0 tabular-nums text-ink-muted">
                                                        {step.marker}
                                                    </span>
                                                    <span className="min-w-0 break-words">{step.text}</span>
                                                </li>
                                            ))}
                                        </ol>
                                    </div>
                                )}

                                {actionsInBody ? actions : null}
                            </div>
                        ) : null}

                        {actionsInBody ? null : actions}
                    </WindowScope>
                </Dialog.Content>
            </Dialog.Portal>
        </Dialog.Root>
    );
};
