'use client';

/**
 * @module CookingAlarm — the web alarm dialog: a Radix `AlertDialog` on the inverse surface, open for as long as it is
 * rendered. Its host renders it only while a timer rings, so the dialog is the whole of "the alarm is showing".
 *
 * - Escape is Stop: `onOpenChange(false)` maps to `onStop`, with no mode prop (designer D104). A press outside does
 *   nothing, and the browser's Back is untouched (D103).
 * - It is named by its headline, then its overline, and described by its body (D109).
 * - It takes no focus itself: the host moves it to Stop through the screen's focus store when it opens. When it closes,
 *   focus goes back to the control the cook was on; if that control is gone, the host is told (D109).
 * - The alert dialog role says the first ring once, when it opens. When the dialog stays up for the NEXT ringing timer,
 *   focus stays on Stop and the house `LiveRegion` says that timer's words. It sits inside the dialog, because
 *   `aria-modal` hides regions outside it from some screen readers, and it is empty for the first ring (D113).
 *
 * @pattern Adapter over `@radix-ui/react-alert-dialog`, with the design-system `Button`
 */
import { Button } from '@commise/ui/button';
import { DialogActions } from '@commise/ui/dialog-actions';
import { useReturnFocusOnClose } from '@commise/ui/dialog-focus';
import { FOCUS_RING_CLASS } from '@commise/ui/focus-ring';
import { LiveRegion } from '@commise/ui/live-region';
import { surfaceToneClass } from '@commise/ui/surface-tone';
import * as AlertDialog from '@radix-ui/react-alert-dialog';
import { useId, type FC } from 'react';

import { ALARM_FOCUS_ID } from '../cookingFocusIds.js';
import type { CookingAlarmProps } from './cookingAlarmProps.js';

/**
 * The dialog's box, in pieces so no line runs past 120 characters. `z-[60]`, not the house `z-50`: the alarm draws
 * above an open sheet and the snackbar host (AE14). The `32px` is a fixed 16 px gutter each side, in px on purpose: a
 * screen-edge gutter must not grow with text size, or at 200% it starves the dialog (designer, D108 is about widths).
 */
const CONTENT_CLASS = [
    'fixed left-1/2 top-1/2 z-[60] flex w-[calc(100%-32px)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col gap-4',
    'max-h-[calc(100dvh-2rem)] rounded-xl px-6 py-6 text-inverse-ink shadow-lg',
    surfaceToneClass('inverse'),
].join(' ');

/**
 * A scroll region: it takes the height the dialog has left, so Stop stays in view on a short window or at large text
 * (D114). The words use one, and "Not yet?" with the add buttons another. The add buttons inside the second
 * region are focusable, so it needs no tab stop of its own.
 */
const SCROLL_CLASS = 'flex min-h-0 flex-col gap-4 overflow-y-auto';

/** The words region is also a tab stop, so a keyboard can scroll it where a browser would not focus it (Safari). */
const WORDS_CLASS = `${SCROLL_CLASS} ${FOCUS_RING_CLASS.inset}`;

/**
 * The web alarm dialog.
 *
 * @param props - The alarm's words and its events.
 * @returns The dialog, always open.
 * @componentKind orchestration
 */
export const CookingAlarm: FC<CookingAlarmProps> = ({
    overline,
    headline,
    body,
    rangeNote,
    notYet,
    stopLabel,
    add5Label,
    add10Label,
    onStop,
    onAddFive,
    onAddTen,
    onShown,
    onFocusLost,
    announcement,
    occurrence,
}) => {
    const headlineId = useId();
    const overlineId = useId();
    const returnFocus = useReturnFocusOnClose(true);

    return (
        <AlertDialog.Root
            open
            onOpenChange={(next) => {
                if (!next) {
                    onStop();
                }
            }}
        >
            <AlertDialog.Portal>
                <AlertDialog.Overlay className="fixed inset-0 z-[60] bg-scrim" />
                <AlertDialog.Content
                    aria-modal="true"
                    aria-labelledby={`${headlineId} ${overlineId}`}
                    // With no body there is no Description, and Radix would point `aria-describedby` at nothing.
                    {...(body === undefined ? { 'aria-describedby': undefined } : {})}
                    onOpenAutoFocus={(event) => {
                        // AlertDialog already prevents its own auto focus when it has no Cancel. This call states our
                        // contract, so a swap to Dialog or a Cancel button cannot start taking focus.
                        event.preventDefault();
                        onShown();
                    }}
                    onCloseAutoFocus={(event) => {
                        returnFocus(event);

                        if (document.activeElement === document.body) {
                            onFocusLost();
                        }
                    }}
                    className={CONTENT_CLASS}
                >
                    <LiveRegion politeness="assertive" visuallyHidden occurrence={occurrence}>
                        {announcement}
                    </LiveRegion>
                    <div role="region" aria-labelledby={headlineId} tabIndex={0} className={WORDS_CLASS}>
                        <p id={overlineId} className="text-meta text-inverse-ink">
                            {overline}
                        </p>
                        <AlertDialog.Title id={headlineId} className="text-section-title text-inverse-ink">
                            {headline}
                        </AlertDialog.Title>
                        {body === undefined ? null : (
                            <AlertDialog.Description className="text-body text-inverse-ink">
                                {body}
                            </AlertDialog.Description>
                        )}
                        {rangeNote === undefined ? null : <p className="text-body text-inverse-ink">{rangeNote}</p>}
                    </div>
                    <Button variant="primary" size="lg" width="fill" icon="x" focusId={ALARM_FOCUS_ID} onPress={onStop}>
                        {stopLabel}
                    </Button>
                    <div className={SCROLL_CLASS}>
                        <p className="text-meta text-inverse-ink">{notYet}</p>
                        <DialogActions sideBySideFrom={400} shares="equal">
                            <Button variant="secondary" icon="plus" width="fill" onPress={onAddFive}>
                                {add5Label}
                            </Button>
                            <Button variant="secondary" icon="plus" width="fill" onPress={onAddTen}>
                                {add10Label}
                            </Button>
                        </DialogActions>
                    </div>
                </AlertDialog.Content>
            </AlertDialog.Portal>
        </AlertDialog.Root>
    );
};
