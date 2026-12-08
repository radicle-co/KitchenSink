'use client';

/**
 * @module useCookingTimerDock — everything the timer dock does, so its leaves only draw: the rows with working
 * controls, the offer to time a step, the Undo snackbar after Cancel, and where focus goes after each press.
 *
 * @pattern Mediator — one hook between the timer store, the alarm sound, the snackbar and the controls, so no leaf
 * talks to another. The commands it sends are Command objects the store applies.
 */
import { commonMessages } from '@commise/features-core/common';
import { fillTemplate } from '@commise/i18n';
import { useMessages } from '@commise/i18n/react';
import { stepDigestsOf } from '@kitchensink/cooking-core';
import type { TimerRowAction } from '@commise/ui/cooking-timer-row';
import type { FocusRequestStore } from '@commise/ui/focus-request';
import { useSnackbar, type SnackbarHandle } from '@commise/ui/snackbar';
import { useEffect, useState, useSyncExternalStore } from 'react';

import {
    COOKING_FORWARD_FOCUS_ID,
    TIMER_OFFER_FOCUS_ID,
    timerCancelFocusId,
    timerPrimaryFocusId,
} from '../cookingFocusIds.js';
import type { CookingRecipe } from '../cookingViewProps.js';
import { cookingMessages } from '../messages.js';
import { useAlarmSound } from './alarmSound.js';
import { shownDuration, timerNameOf } from './timerCopy.js';
import { offerShownWithout, timerDockView, type DockRow } from './timerDockView.js';
import { timerStepOf } from './timerStep.js';
import { useCookingTimers } from './useCookingTimers.js';
import { useSecondTick } from './useSecondTick.js';
import { useTimerStore } from './useTimerStore.js';

/** What every row carries: the timer's id (its key) and what its summary draws. */
type RowBase = Pick<DockRow, 'id' | 'summary'>;

/**
 * One row of the dock, in the rows' own vocabulary: the controls its state offers, each with its press and the id it
 * answers to in the focus store. The screen chooses the row component from `kind`.
 */
export type TimerDockRow =
    | (RowBase & { readonly kind: 'running'; readonly pause: TimerRowAction; readonly cancel: TimerRowAction })
    | (RowBase & { readonly kind: 'paused'; readonly resume: TimerRowAction; readonly cancel: TimerRowAction })
    | (RowBase & { readonly kind: 'done'; readonly stop: TimerRowAction });

/** The part of the screen's focus store the dock needs: it asks for focus, and reads where focus is. */
export type DockFocus = Pick<FocusRequestStore, 'request' | 'subscribe' | 'focusedId'>;

/** What the dock draws and does. */
export interface TimerDock {
    readonly rows: readonly TimerDockRow[];
    /** The "Time ..." offer, or `undefined` when a timer is live or the step has no length. */
    readonly offer: TimerRowAction | undefined;
    /**
     * Advances when a Cancel or Stop on Done takes a row away, so Done's title can take focus the button lost. A
     * counter, so nothing stays pending: it is inert on mount.
     */
    readonly doneTitleSignal: number;
}

/** What the dock needs. */
export interface TimerDockInput {
    readonly recipe: Pick<CookingRecipe, 'id' | 'steps'>;
    /** The 0-based index among the steps with text, as the step walk counts. */
    readonly stepIndex: number;
    /** The length the step's text offers, or `undefined` when it offers none. */
    readonly offerMs: number | undefined;
    readonly locale: string;
    /** Whether the session is on Done: no Next and no offer draw there, so Cancel asks for no focus. */
    readonly finished: boolean;
    /** Where the dock asks for focus, and reads where it is. The screen owns the store and its provider. */
    readonly focus: DockFocus;
}

/** A held Undo: the snackbar that offers it, and the timer it brings back. */
interface HeldUndo {
    readonly handle: SnackbarHandle;
    readonly id: string;
}

/**
 * The timer dock for the step now open.
 *
 * @param input - The recipe, the step, the length it offers, the locale and whether the session is finished.
 * @returns The rows, the offer and the forward focus request.
 * @throws {Error} When no `TimerProvider` or no `SnackbarHost` is above.
 * @sideEffect Sends timer commands, primes the alarm sound inside the press, shows and withdraws a snackbar, and on
 *   unmount withdraws it and lets the held Undo go.
 */
export function useCookingTimerDock({
    recipe,
    stepIndex,
    offerMs,
    locale,
    finished,
    focus,
}: TimerDockInput): TimerDock {
    const copy = useMessages(cookingMessages);
    const common = useMessages(commonMessages);
    const store = useTimerStore();
    const snackbar = useSnackbar();
    const sound = useAlarmSound();
    const { order, command, start } = useCookingTimers();
    const [doneTitleSignal, setDoneTitleSignal] = useState(0);

    // Done draws neither an offer nor Next, so Done's title takes the focus a Cancel or Stop button lost there.
    const bumpIfDone = (): void => {
        if (finished) {
            setDoneTitleSignal((signal) => signal + 1);
        }
    };

    const [held, setHeld] = useState<HeldUndo | undefined>(undefined);
    const running = order.some((entry) => entry.kind === 'live' && entry.timer.kind === 'running');
    const nowMs = useSecondTick(running);
    const view = timerDockView({ order, recipe, nowMs, copy, locale });

    useEffect(() => {
        if (held === undefined) {
            return undefined;
        }

        return () => {
            snackbar.withdraw(held.handle);
            command({ kind: 'discardUndo', id: held.id });
        };
    }, [held, snackbar, command]);

    /**
     * The length the offer would carry: the step's, while the offer shows (once the timer `without` is gone). The one
     * place that rule is applied to this step, read by the offer and by the focus choice.
     */
    const offerLength = (without?: string): number | undefined =>
        offerMs !== undefined && offerShownWithout(order, without) ? offerMs : undefined;

    /**
     * Where focus goes once a row's last control is gone (Cancel, or Stop on a step): the offer if it will show, else
     * the forward control, and only what the same change shows. Done has neither, so its title takes it.
     */
    const afterRowGone = (row: DockRow): void => {
        if (finished) {
            bumpIfDone();

            return;
        }

        focus.request(offerLength(row.id) === undefined ? COOKING_FORWARD_FOCUS_ID : TIMER_OFFER_FOCUS_ID);
    };

    const cancel = (row: DockRow): void => {
        const timer = store.getSnapshot().timers.find((candidate) => candidate.id === row.id);

        command({ kind: 'cancel', id: row.id, run: row.run });

        const undo = store.getSnapshot().undo;

        if (timer === undefined || undo === undefined) {
            return;
        }

        const label = timerNameOf(timer, timerStepOf(timer, recipe), copy.timer).text;
        const handle = snackbar.show({
            message: fillTemplate(copy.dock.cancelled, { label }),
            action: {
                label: common.undo,
                onAction: () => {
                    sound.prime();
                    command({ kind: 'restore' });
                    focus.request(timerPrimaryFocusId(undo.id));
                },
            },
            onTimeout: () => {
                command({ kind: 'discardUndo', id: undo.id });
            },
        });

        setHeld({ handle, id: undo.id });

        afterRowGone(row);
    };

    const action = (label: string, focusId: string, onPress: () => void): TimerRowAction => ({
        label,
        onPress,
        focusId,
    });

    const rows = view.rows.map((row): TimerDockRow => {
        const { id, summary } = row;
        const primaryId = timerPrimaryFocusId(id);
        const cancelAction = (label: string): TimerRowAction =>
            action(label, timerCancelFocusId(id), () => {
                cancel(row);
            });

        switch (row.kind) {
            case 'running':
                return {
                    kind: 'running',
                    id,
                    summary,
                    pause: action(row.pauseLabel, primaryId, () => {
                        command({ kind: 'pause', id, run: row.run });
                        // The paused row is another component, so its Resume mounts new and takes this request.
                        focus.request(primaryId);
                    }),
                    cancel: cancelAction(row.cancelLabel),
                };
            case 'paused':
                return {
                    kind: 'paused',
                    id,
                    summary,
                    resume: action(row.resumeLabel, primaryId, () => {
                        sound.prime();
                        command({ kind: 'resume', id, run: row.run });
                        focus.request(primaryId);
                    }),
                    cancel: cancelAction(row.cancelLabel),
                };
            case 'done':
                return {
                    kind: 'done',
                    id,
                    summary,
                    stop: action(row.stopLabel, primaryId, () => {
                        command({ kind: 'stop', id, run: row.run });
                        afterRowGone(row);
                    }),
                };
        }
    });

    useHandOffToStop(rows, focus);

    const shownOfferMs = offerLength();
    const offer =
        shownOfferMs !== undefined
            ? action(
                  fillTemplate(copy.step.timeOffer, { duration: shownDuration(shownOfferMs, copy.duration) }),
                  TIMER_OFFER_FOCUS_ID,
                  () => {
                      sound.prime();
                      const id = start({
                          recipeId: recipe.id,
                          stepIndex,
                          stepDigest: stepDigestsOf(recipe.steps)[stepIndex] ?? '',
                          label: undefined,
                          origin: { kind: 'offer', lineIndex: null },
                          durationMs: shownOfferMs,
                      });

                      if (id !== undefined) {
                          focus.request(timerPrimaryFocusId(id));
                      }
                  },
              )
            : undefined;

    return { rows, offer, doneTitleSignal };
}

/** What the hand-off rule remembers of the render before: each row's state, where focus was, and who to hand off. */
interface Seen {
    readonly signature: string;
    readonly kinds: Readonly<Record<string, TimerDockRow['kind']>>;
    readonly focused: string | null;
    /** The timers that ended in the render that made this record, with focus on their Pause or Cancel. */
    readonly handOff: readonly string[];
}

/**
 * When a running timer ends while its own Pause or Cancel holds focus, asks for focus on its Stop (decisions/0138
 * section 10), because the row swap unmounts the control and a browser would drop focus to the page.
 *
 * The decision is made in the render that shows the Done row, from where focus was in the render BEFORE (the documented
 * "store information from previous renders" pattern), so a blur that fires as the old control unmounts cannot change
 * it. The request itself is made in the commit's effect. Where focus is comes from the store; on native only a keyboard
 * or D-pad focus is reported, so a screen-reader cursor is a named gap (U5).
 *
 * @sideEffect Subscribes to the focus store; after the commit that shows a Done row, asks for focus on it.
 */
function useHandOffToStop(rows: readonly TimerDockRow[], focus: DockFocus): void {
    const focused = useSyncExternalStore(focus.subscribe, focus.focusedId, focus.focusedId);
    const kinds = Object.fromEntries(rows.map((row) => [row.id, row.kind]));
    const signature = JSON.stringify([kinds, focused]);
    const [seen, setSeen] = useState<Seen>({ signature, kinds, focused, handOff: [] });

    if (seen.signature !== signature) {
        const handOff = rows
            .filter(
                (row) =>
                    row.kind === 'done' &&
                    seen.kinds[row.id] === 'running' &&
                    (seen.focused === timerPrimaryFocusId(row.id) || seen.focused === timerCancelFocusId(row.id)),
            )
            .map((row) => row.id);

        setSeen({ signature, kinds, focused, handOff });
    }

    useEffect(() => {
        seen.handOff.forEach((id) => {
            focus.request(timerPrimaryFocusId(id));
        });
    }, [seen.handOff, focus]);
}
