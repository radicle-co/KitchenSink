'use client';

/**
 * @module CookingAlarm — the web alarm dialog: a Radix `AlertDialog` on the inverse surface, open for as long as it is
 * rendered. Its host renders it only while a timer rings, so the dialog is the whole of "the alarm is showing".
 *
 * - Escape is Stop: `onOpenChange(false)` maps to `onStop`, with no mode prop (designer D104). A press outside does
 *   nothing, and the browser's Back is untouched (D103).
 * - Short and wide, it is two columns: the words scroll on the start side; Stop is first in the actions column on the
 *   end side, and the add-time region scrolls below it (D114).
 * - It is named by its headline, then its overline, and described by its body (D109).
 * - Short (`alarm-short`), the words are drawn headline, timer name, body, range note, rang part, "Not yet?" (D128).
 *   Only the CSS order moves them: the DOM, and so the reading order, is the same in both states.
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
 * above an open sheet and the snackbar host (AE14). The gap between the columns and the vertical padding are px, and
 * so is the side padding below 448 px, where the dialog is also full width: rem lengths double at 200% text and starve
 * the buttons (a label never wraps, designer 0153) and the words, and an outer margin would cost 32 px more. From
 * 448 px it keeps a 16 px gutter and the rem side padding.
 *
 * The `alarm-two-column` variant (D123; one rule with native, generated from the constants in `tokens/themeCss.ts`)
 * is a window wider than tall, at least 560 px wide and short. There the dialog is two columns, the words on the start
 * side and the actions on the end side (D114), with px padding, because at 200% text on a 320 px tall window the rem
 * ones leave no room for Stop and one button.
 */
const CONTENT_CLASS = [
    'fixed left-1/2 top-1/2 z-[60] flex w-full min-[448px]:w-[calc(100%-32px)] max-w-md alarm-two-column:max-w-2xl',
    '-translate-x-1/2 -translate-y-1/2 flex-col alarm-two-column:flex-row gap-[16px]',
    'max-h-[calc(100dvh-32px)] overflow-y-auto rounded-xl px-[16px] min-[448px]:px-6 alarm-two-column:px-[16px]',
    'py-[16px] min-[448px]:py-6 alarm-two-column:py-[16px] text-inverse-ink shadow-lg',
    surfaceToneClass('inverse'),
].join(' ');

/**
 * The words: a scroll region that gives up its height first, so Stop stays in view on a short window or at large text
 * (D114). It is also a tab stop, so a keyboard can scroll it where a browser would not focus it (Safari); the region
 * that holds the add buttons needs none, because its buttons are focusable.
 */
const WORDS_CLASS = [
    'flex min-h-0 flex-col gap-4 alarm-short:gap-[16px] overflow-y-auto alarm-two-column:flex-1',
    'alarm-two-column:min-w-0',
    FOCUS_RING_CLASS.inset,
].join(' ');

/**
 * The actions column: Stop first, then the add-time region. Two columns, its width is its Stop button's (`w-max`:
 * "Not yet?" and the add row add none), so a longer Stop label widens it; the en-XA row guards
 * that no button label wraps. Its minimum height is Stop (3.25 rem), the gap and the add region's floor, spelled out
 * because a browser does not take a scroll box's floor into its parent's content size. In a column it shrinks before
 * the words (`shrink-10`), so the words keep at least two lines.
 */
const ACTIONS_CLASS = [
    'flex min-h-[calc(3.25rem+16px+2.75rem+8px)] shrink-10 flex-col gap-[16px]',
    'alarm-two-column:w-max alarm-two-column:flex-none',
].join(' ');

/**
 * "Not yet?" and the add buttons scroll here, and never below one button (a medium button is 2.75 rem and grows with
 * text) and its 4 px focus ring on each side. The ring room is px padding with the matching negative margin, so it
 * does not double with the text and does not move the layout.
 */
const MORE_CLASS = 'flex min-h-[calc(2.75rem+8px)] -m-[4px] flex-col gap-4 overflow-y-auto scroll-p-[4px] p-[4px]';

/**
 * The "Not yet?" line sits in the actions with the add buttons and, when the window is short (`alarm-short`), at the
 * end of the words instead (D123). Two copies are rendered and CSS draws one: `display: none` takes the other out of
 * the tree, so a reader gets the line once, in the place it is drawn, and the DOM order is the order on screen. The
 * actions then hold only buttons, with the first one in view.
 */
const NOT_YET_CLASS = 'text-meta text-inverse-ink';

/** A line drawn only in the short window: the timer's name under the headline, and when it rang after the words. */
const SHORT_ONLY_CLASS = 'hidden text-meta text-inverse-ink alarm-short:block';

/**
 * The web alarm dialog.
 *
 * @param props - The alarm's words and its events.
 * @returns The dialog, always open.
 * @componentKind orchestration
 */
export const CookingAlarm: FC<CookingAlarmProps> = ({
    overline,
    timerName,
    rang,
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
                        {/* Named by it in both states: a referenced element is read into the name even when hidden. */}
                        <p id={overlineId} className="text-meta text-inverse-ink alarm-short:hidden">
                            {overline}
                        </p>
                        <p className={`${SHORT_ONLY_CLASS} alarm-short:order-2 alarm-short:-mt-[8px]`}>{timerName}</p>
                        <p className={`${SHORT_ONLY_CLASS} alarm-short:order-4`}>{rang}</p>
                        <AlertDialog.Title
                            id={headlineId}
                            className="text-section-title text-inverse-ink alarm-short:order-1"
                        >
                            {headline}
                        </AlertDialog.Title>
                        {body === undefined ? null : (
                            <AlertDialog.Description className="whitespace-pre-wrap text-body text-inverse-ink alarm-short:order-3">
                                {body}
                            </AlertDialog.Description>
                        )}
                        {rangeNote === undefined ? null : (
                            <p className="text-body text-inverse-ink alarm-short:order-3">{rangeNote}</p>
                        )}
                        <p className={`${NOT_YET_CLASS} hidden alarm-short:order-5 alarm-short:block`}>{notYet}</p>
                    </div>
                    <div className={ACTIONS_CLASS}>
                        <Button
                            variant="primary"
                            size="lg"
                            width="fill"
                            icon="x"
                            focusId={ALARM_FOCUS_ID}
                            onPress={onStop}
                        >
                            {stopLabel}
                        </Button>
                        <div className={MORE_CLASS}>
                            <p className={`${NOT_YET_CLASS} w-0 min-w-full alarm-short:hidden`}>{notYet}</p>
                            <DialogActions sideBySideFrom={400} shares="equal">
                                <Button variant="secondary" width="fill" onPress={onAddFive}>
                                    {add5Label}
                                </Button>
                                <Button variant="secondary" width="fill" onPress={onAddTen}>
                                    {add10Label}
                                </Button>
                            </DialogActions>
                        </div>
                    </div>
                </AlertDialog.Content>
            </AlertDialog.Portal>
        </AlertDialog.Root>
    );
};
