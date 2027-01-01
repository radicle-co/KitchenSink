/**
 * @module @commise/features-account/danger/AccountEraseDialog — the WEB account-erasure dialog (CR-002 / U4b).
 *
 * A controlled `Dialog` built on `@radix-ui/react-dialog` — Radix owns focus-trapping, Escape-to-dismiss,
 * backdrop-click dismiss, and the `role="dialog"` + `aria-describedby` wiring from its `Description` part. The leaf
 * names the dialog by its title's `titleId` and supplies the Commise visual language and the phrase gate. The
 * host nests the donate election in it. `onOpenChange(false)` (Escape + backdrop) maps onto the same `cancel` the
 * Cancel button uses — one exit path, not two.
 *
 * At opening the focus is on the title, so the cook sees and hears what the dialog does before any field, and closing
 * gives the focus back to what opened it. The title takes the focus by code only: it is no Tab stop.
 *
 * The leaf decides nothing about the two buttons: its caller says whether each is `disabled`, whether the confirm is
 * `busy` and what stands at the button (`waitLine`), so the two platforms cannot gate differently. A failure is seen
 * as `errorLine` and heard from one hidden region, mounted empty with the dialog: a region that mounts with its text
 * speaks at the opening on iOS.
 *
 * The frame and type roles are the Close dialog's (`@commise/ui` `ConfirmDialog`): a `rounded-lg` `paper-overlay`
 * panel, a `section-title` title, a `body` / `inkMuted` description, the design-system `Input` and buttons. The
 * warning is not painted red end to end; a `dangerText` glyph stands beside it, and its words already say
 * "permanently" and "cannot be undone", so colour is never the only cue (`buildSpec.md` §10). It stays a Radix
 * `Dialog`, not the `AlertDialog` under `ConfirmDialog`, because it holds a form (the phrase, and the election the
 * host nests).
 *
 * The foot (the buttons, with the busy line, the error line and the line at the button above them) is the scroller's
 * last child, always. It is `sticky` at the bottom while the line at the button and the buttons are at most half of the
 * dialog, and scrolls with the body when they are taller, so at a low window the phrase field can still be brought
 * whole into view (`compactHeightLayout.md` §3.2). The rule does not read the error line, so a refused press never
 * unpins the foot. The scroller opts out of scroll anchoring: else the browser holds the buttons still when the error
 * line appears above them, and on a window about 150 px high the whole line is pushed out of view.
 *
 * @pattern Adapter over `@radix-ui/react-dialog` for the modal semantics.
 * @pattern Compound Components — the host nests the parts of the election.
 */
import { Button } from '@commise/ui/button';
import { useReturnFocusOnClose } from '@commise/ui/dialog-focus';
import { DialogActions } from '@commise/ui/dialog-actions';
import { Icon } from '@commise/ui/icon';
import { FieldLabel, Input } from '@commise/ui/input';
import { LiveRegion } from '@commise/ui/live-region';
import { surfaceToneClass } from '@commise/ui/surface-tone';
import { usePinnedFooter } from '@commise/ui/pinned-footer';
import { useRenderedHeight } from '@commise/ui/rendered-height';
import { WindowScope } from '@commise/ui/window-scope';
import * as Dialog from '@radix-ui/react-dialog';
import { useEffect, useId, useState, type FC } from 'react';

import { ACCOUNT_ERASURE_CONFIRMATION_PHRASE } from '../erasure.js';
import { EraseConfirmWait } from './EraseConfirmWait.js';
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
    children,
    waitLine,
    announcement,
    phrase,
    onPhraseChange,
    errorLine,
    alert,
    confirm,
    cancel,
}) => {
    const { erase } = useMessages(accountDangerMessages);
    // The foot is the scroller's last item. It is `sticky` at the scroller's bottom while the line at the button and
    // the buttons are at most half of the dialog, and scrolls with the body when they are taller
    // (`docs/design/compactHeightLayout.md` §3.2). The error line is not measured, so a refused press never unpins it.
    // The foot's whole height is the snackbar's lift and the scroll padding while pinned, so neither Cancel nor Erase
    // is covered.
    const { unpinned, frameRef, footerRef } = usePinnedFooter({ top: 'none' });
    const [foot, setFoot] = useState<HTMLElement | null>(null);
    const footHeight = useRenderedHeight(foot, 0);
    const titleId = useId();
    const onCloseAutoFocus = useReturnFocusOnClose(open);

    // Two things can take the focused field out of view. The line at the button or the error line makes the foot grow
    // and can cover it, and a foot that pins again when a line goes can too. A list that fails with the whole phrase
    // typed grows the body above the field and pushes it down, also while the foot is not pinned; with only part of the
    // phrase typed, the next key brings the field back. The triggers are the lines and the measured height: a line
    // can change and leave the height, and the scroll padding that keeps the field clear is that height, measured after
    // the draw. The first measurement at opening must not scroll past the title, so only a focused field moves.
    useEffect(() => {
        const scroller = foot?.parentElement;
        const focused = document.activeElement;

        if (
            // Only the phrase field, the dialog's one input, is followed. A scroll to the title or to a locked
            // row would pull the cook back up.
            !(focused instanceof HTMLInputElement) ||
            !scroller?.contains(focused) ||
            foot?.contains(focused)
        ) {
            return;
        }

        focused.scrollIntoView({ block: 'nearest' });
    }, [announcement, foot, footHeight, unpinned, waitLine]);

    return (
        // ⛔ No dismissal while `cancel` is disabled: the erasure that this dialog started is still in flight.
        <Dialog.Root
            open={open}
            onOpenChange={(next) => {
                if (!next && !cancel.disabled) {
                    cancel.onPress();
                }
            }}
        >
            <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-50 bg-scrim" />
                <Dialog.Content
                    ref={frameRef}
                    className={CONTENT_CLASS}
                    aria-labelledby={titleId}
                    onOpenAutoFocus={(event) => {
                        event.preventDefault();
                        document.getElementById(titleId)?.focus();
                    }}
                    onCloseAutoFocus={onCloseAutoFocus}
                >
                    {/* The dialog does not scroll itself, so the snackbar's outlet, which is absolute in it, stays
                        put while this box scrolls. */}
                    <WindowScope footHeight={unpinned ? undefined : footHeight}>
                        <div
                            className="flex min-h-0 flex-col overflow-y-auto rounded-lg [overflow-anchor:none]"
                            style={unpinned ? undefined : { scrollPaddingBottom: `${String(footHeight)}px` }}
                        >
                            <div className="flex shrink-0 flex-col gap-4 px-6 pb-3 pt-6">
                                <Dialog.Title
                                    id={titleId}
                                    tabIndex={-1}
                                    className="text-section-title text-ink outline-none"
                                >
                                    {erase.title}
                                </Dialog.Title>
                                <div className="flex items-start gap-2">
                                    <span aria-hidden="true" className="mt-0.5 shrink-0 text-danger-text">
                                        <Icon name="triangleAlert" size={20} />
                                    </span>
                                    <Dialog.Description className="text-body text-ink-muted">
                                        {erase.warning}
                                    </Dialog.Description>
                                </div>
                                <p className="text-body text-ink-muted">{erase.distinction}</p>

                                {children}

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
                            <div ref={setFoot} className={`${FOOT_CLASS}${unpinned ? '' : ' sticky bottom-0'}`}>
                                {confirm.busy ? (
                                    <p className="px-6 pt-2 text-meta text-ink-muted">{erase.busyLabel}</p>
                                ) : null}
                                {errorLine === undefined ? null : (
                                    <p className="px-6 pt-2 text-meta text-danger-text">{errorLine}</p>
                                )}
                                <LiveRegion politeness="assertive" occurrence={alert.occurrence} visuallyHidden>
                                    {alert.line}
                                </LiveRegion>
                                <div ref={footerRef}>
                                    <EraseConfirmWait line={waitLine} spoken={announcement} />
                                    <div className="px-6 pb-6 pt-2">
                                        <DialogActions sideBySideFrom={400}>
                                            <Button
                                                variant="secondary"
                                                icon="x"
                                                width="fill"
                                                disabled={cancel.disabled}
                                                onPress={cancel.onPress}
                                            >
                                                {erase.cancel}
                                            </Button>
                                            <Button
                                                {...(waitLine === undefined ? {} : { description: waitLine })}
                                                variant="destructive"
                                                tone="confirm"
                                                icon="trash"
                                                width="fill"
                                                busy={confirm.busy}
                                                disabled={confirm.disabled}
                                                onPress={confirm.onPress}
                                            >
                                                {erase.confirm}
                                            </Button>
                                        </DialogActions>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </WindowScope>
                </Dialog.Content>
            </Dialog.Portal>
        </Dialog.Root>
    );
};
