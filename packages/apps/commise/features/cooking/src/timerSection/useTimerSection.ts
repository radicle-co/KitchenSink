/**
 * @module useTimerSection — the one place where the timer store, the alarm sound, the focus and the copy meet for the
 * timer section and the Start parts.
 *
 * @pattern Mediator — the section's parts know none of each other; each action comes here
 */
import type { CookingRoom } from '../room/cookingRoom.js';
import { doneWordsInsetOf } from './openLayout.js';
import { commonMessages, type CommonMessages } from '@commise/features-core/common';
import { fillTemplate } from '@commise/i18n';
import { useMessages } from '@commise/i18n/react';
import type { FocusRequestStore } from '@commise/ui/focus-request';
import { isWaitingForCook, NO_TIMER, type CatalogLanguage, type TimerState } from '@kitchensink/cooking-core';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { COOKING_FORWARD_FOCUS_ID, timerPrimaryFocusId } from '../cookingFocusIds.js';
import { cookingMessages, type CookingDurationMessages, type CookingMessages } from '../messages.js';
import { useAlarmSound } from '../timer/alarmSound.js';
import { shownDuration } from '../timer/timerCopy.js';
import { useSecondTick } from '../timer/useSecondTick.js';
import { useTimerStore } from '../timer/useTimerStore.js';
import type { CookingHintRecord } from './hintRecord.js';
import { finishQuestionOf, type FinishQuestionView } from './finishQuestion.js';
import { sectionView, type TimerSectionView } from './sectionView.js';
import { startOffer, type StartOffer } from './startOffer.js';
import { TIMER_SECTION_FOCUS_ID, TIMER_TRAY_HEADING_FOCUS_ID } from './timerFocusIds.js';
import { timerSectionMessages, type TimerSectionMessages } from './timerSectionMessages.js';
import { trayRows, type TimerRecipe, type TrayRow, type TrayRowsInput } from './trayRows.js';

/** "+ 5 min". */
const ADD_MS = 5 * 60 * 1000;

/** At this text size a phone shows no hint, and does not use it up. */
const NO_HINT_SCALE = 2;

/** What the section needs from the page: plain values, and the one focus command. */
export interface TimerSectionInput {
    /** The recipe now on screen. */
    readonly recipeId: string;
    readonly recipeOf: (recipeId: string) => TimerRecipe | undefined;
    readonly language: CatalogLanguage | undefined;
    readonly locale: string;
    readonly press: 'tap' | 'click';
    /** The page, which decides the column of a done row's words. */
    readonly room: CookingRoom;
    /** The width of the section's content. */
    readonly width: number;
    readonly focus: Pick<FocusRequestStore, 'request'>;
    /** Whether this device has shown the first timer's hint. */
    readonly hint: CookingHintRecord;
    /** The step on screen, for Start. */
    readonly step: {
        readonly stepIndex: number;
        readonly lines: readonly string[];
        readonly timerSeconds: number | undefined;
        readonly stepDigest: string;
    };
}

/** A row an action is on: its timer and the run it was drawn for. */
type RowRef = Pick<TrayRow, 'id' | 'run'>;

/** What the section draws and does. */
export interface TimerSectionModel {
    readonly view: TimerSectionView;
    /** The words the factory draws the parts with. */
    readonly copy: {
        readonly section: TimerSectionMessages;
        readonly cooking: CookingMessages;
        readonly common: CommonMessages;
    };
    readonly offer: StartOffer;
    readonly finish: FinishQuestionView | undefined;
    /** The one hint of the first timer. It goes when the section opens or the step changes. */
    readonly hint: string | undefined;
    /** Said once, politely, after a Start: a higher `occurrence` says it again. */
    readonly announcement: { readonly text: string; readonly occurrence: number };
    open(): void;
    close(): void;
    start(): void;
    pause(row: RowRef): void;
    resume(row: RowRef): void;
    cancel(row: RowRef): void;
    undo(row: RowRef): void;
    add(row: RowRef): void;
    stop(row: RowRef): void;
    /** Finish, "Stop all". */
    stopAll(): void;
}

/** "5 minute timer started". A length that is not whole minutes under an hour is said as it is shown. */
function startedSpoken(seconds: number, copy: TimerSectionMessages, duration: CookingDurationMessages): string {
    return seconds % 60 === 0 && seconds < 3600
        ? fillTemplate(copy.start.startedSpoken, { count: seconds / 60 })
        : fillTemplate(copy.start.started, { duration: shownDuration(seconds * 1000, duration) });
}

const serverSnapshot = (): TimerState => NO_TIMER;

/**
 * The timer section of one screen.
 *
 * @param input - The recipe and step on screen, the room and the focus command.
 * @returns The views and the actions.
 * @throws {Error} When no `TimerProvider` is above.
 * @sideEffect Sends timer commands, primes the alarm sound inside the press and asks for focus.
 */
export function useTimerSection(input: TimerSectionInput): TimerSectionModel {
    const { recipeId, recipeOf, language, locale, press, room, width, focus, step } = input;
    const { scale } = room;
    const copy = useMessages(timerSectionMessages);
    const cooking = useMessages(cookingMessages);
    const common = useMessages(commonMessages);
    const store = useTimerStore();
    const sound = useAlarmSound();
    const state = useSyncExternalStore(store.subscribe, store.getSnapshot, serverSnapshot);
    const nowMs = useSecondTick(state.timers.some((timer) => timer.kind !== 'paused'));
    // A held Undo is offered by a row of this page, so leaving the page drops it (KTD8).
    useEffect(
        () => () => {
            for (const held of store.getSnapshot().undo) {
                store.command({ kind: 'discardUndo', id: held.id });
            }
        },
        [store],
    );
    // The order the rows had when the section opened; `undefined` while it is closed.
    const [order, setOrder] = useState<readonly string[] | undefined>(undefined);
    const [refusedUndo, setRefusedUndo] = useState<ReadonlySet<string>>(new Set<string>());
    const [refusedStep, setRefusedStep] = useState<number | undefined>(undefined);
    const [hintStep, setHintStep] = useState<number | undefined>(undefined);
    const [announcement, setAnnouncement] = useState({ text: '', occurrence: 0 });
    const open = order !== undefined;

    const viewInput: TrayRowsInput = {
        state,
        recipeId,
        recipeOf,
        nowMs,
        copy,
        cooking,
        locale,
        order,
        refused: refusedUndo,
        space: { width: width - doneWordsInsetOf(room), scale },
        language,
    };

    // The hint belongs to the step it was shown on.
    if (hintStep !== undefined && hintStep !== step.stepIndex) {
        setHintStep(undefined);
    }

    // A timer that appears while the section is open takes the last place, and keeps it. With no row left the section
    // is closed, so the next timer does not open it.
    if (order !== undefined) {
        const ids = trayRows(viewInput).map(({ id }) => id);
        const added = ids.filter((id) => !order.includes(id));

        if (ids.length === 0) {
            setOrder(undefined);
        } else if (added.length > 0) {
            setOrder([...order, ...added]);
        }
    }

    const offer = startOffer({
        recipeId,
        ...step,
        timers: state.timers,
        refused: refusedStep === step.stepIndex,
        copy,
        duration: cooking.duration,
    });

    return {
        view: sectionView({ ...viewInput, open, press }),
        copy: { section: copy, cooking, common },
        offer,
        finish: finishQuestionOf(state.timers, recipeId, copy, locale),
        announcement,
        hint: hintStep !== undefined && !open ? copy.hint[press] : undefined,
        open: () => {
            setHintStep(undefined);
            setOrder(trayRows({ ...viewInput, order: undefined }).map(({ id }) => id));
            focus.request(TIMER_TRAY_HEADING_FOCUS_ID);
        },
        close: () => {
            if (!open) {
                return;
            }

            setOrder(undefined);

            // An Undo lives as long as the row that offers it.
            for (const held of store.getSnapshot().undo) {
                store.command({ kind: 'discardUndo', id: held.id });
            }

            // With no timer left there is no bar to take the focus, and an open request would take the next one's.
            focus.request(store.getSnapshot().timers.length > 0 ? TIMER_SECTION_FOCUS_ID : COOKING_FORWARD_FOCUS_ID);
        },
        start: () => {
            if (offer.kind !== 'start') {
                return;
            }

            sound.prime();
            const id = store.start({
                recipeId,
                stepIndex: step.stepIndex,
                stepDigest: step.stepDigest,
                label: undefined,
                origin: { kind: 'offer', lineIndex: offer.lineIndex ?? null },
                durationMs: offer.seconds * 1000,
            });
            setRefusedStep(id === undefined ? step.stepIndex : undefined);

            if (id !== undefined && !(press === 'tap' && scale >= NO_HINT_SCALE)) {
                // The record answers "shown" on a failed read, and reports a failed write itself.
                void input.hint.wasShown().then(async (shown) => {
                    if (!shown) {
                        setHintStep(step.stepIndex);
                        await input.hint.markShown();
                    }
                });
            }

            if (id !== undefined) {
                const text = startedSpoken(offer.seconds, copy, cooking.duration);

                setAnnouncement(({ occurrence }) => ({
                    text,
                    occurrence: occurrence + 1,
                }));
            }
        },
        pause: ({ id, run }) => {
            store.command({ kind: 'pause', id, run });
            // The paused row is another component: its button mounts new and takes this request.
            focus.request(timerPrimaryFocusId(id));
        },
        resume: ({ id, run }) => {
            sound.prime();
            store.command({ kind: 'resume', id, run });
            focus.request(timerPrimaryFocusId(id));
        },
        cancel: ({ id, run }) => {
            store.command({ kind: 'cancel', id, run });
            focus.request(timerPrimaryFocusId(id));
        },
        undo: ({ id }) => {
            sound.prime();
            store.command({ kind: 'restore', id });

            // Still held: the restore was refused at the limit.
            if (store.getSnapshot().undo.some((held) => held.id === id)) {
                setRefusedUndo((refused) => new Set(refused).add(id));

                return;
            }

            setRefusedUndo((refused) => new Set([...refused].filter((other) => other !== id)));
            focus.request(timerPrimaryFocusId(id));
        },
        add: ({ id, run }) => {
            sound.prime();
            store.command({ kind: 'addTime', id, run, addMs: ADD_MS });
            focus.request(timerPrimaryFocusId(id));
        },
        stop: ({ id, run }) => {
            store.command({ kind: 'stop', id, run });
            focus.request(
                store.getSnapshot().timers.length + store.getSnapshot().undo.length > 0
                    ? TIMER_TRAY_HEADING_FOCUS_ID
                    : COOKING_FORWARD_FOCUS_ID,
            );
        },
        stopAll: () => {
            for (const timer of state.timers.filter((one) => one.recipeId === recipeId)) {
                const { id, run } = timer;

                if (isWaitingForCook(timer)) {
                    store.command({ kind: 'stop', id, run });
                } else {
                    // `stop` leaves a live timer be. Cancel holds an Undo, which the cook who finishes does not want.
                    store.command({ kind: 'cancel', id, run });
                    store.command({ kind: 'discardUndo', id });
                }
            }
        },
    };
}
