/**
 * @module useTimerSection — the one place where the timer store, the alarm sound, the focus and the copy meet for the
 * timer section and the Start parts.
 *
 * @pattern Mediator — the section's parts know none of each other; each action comes here
 */
import type { CookingRoom } from '../room/cookingRoom.js';
import { doneWordsWidthOf } from './openLayout.js';
import { commonMessages, type CommonMessages } from '@commise/features-core/common';
import { useMessages } from '@commise/i18n/react';
import type { FocusRequestStore } from '@commise/ui/focus-request';
import { NO_TIMER, TIMER_LIMIT, type CatalogLanguage, type TimerState } from '@kitchensink/cooking-core';
import { useEffect, useEffectEvent, useState, useSyncExternalStore } from 'react';

import { timerCancelFocusId, timerPrimaryFocusId } from '../cookingFocusIds.js';
import { cookingMessages, type CookingMessages } from '../messages.js';
import type { RefusedTimer } from '../timer/timerStore.js';
import { useAlarmSound } from '../timer/alarmSound.js';
import { useSecondTick } from '../timer/useSecondTick.js';
import { useTimerStore } from '../timer/useTimerStore.js';
import { useCookingHint } from './hintContext.js';
import { finishQuestionOf, type FinishQuestionView } from './finishQuestion.js';
import { sectionView, type TimerSectionView } from './sectionView.js';
import { startOffer, type StartOffer } from './startOffer.js';
import {
    TIMER_SECTION_FOCUS_ID,
    TIMER_START_FOCUS_ID,
    TIMER_STARTED_FOCUS_ID,
    TIMER_TRAY_HEADING_FOCUS_ID,
} from './timerFocusIds.js';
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
    /** Where the focus goes when no timer is left to hold it: the screen knows what stands on the page. */
    readonly focusAfterGone: () => void;
    /** The page, which decides the column of a done row's words. */
    readonly room: CookingRoom;
    readonly focus: Pick<FocusRequestStore, 'request' | 'focusedId'>;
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
    open(): void;
    close(): void;
    /** Closes with no focus request: the focus belongs to what the cook pressed, or to the new step. */
    closeQuietly(): void;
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
    const { recipeId, recipeOf, language, locale, press, room, focus, focusAfterGone, step } = input;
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
    // Read as the page opens, so a Start knows the answer at once. While it is not known, it counts as shown.
    const [hintShown, setHintShown] = useState(true);
    const hintRecord = useCookingHint();
    useEffect(() => {
        void hintRecord.wasShown().then(setHintShown);
    }, [hintRecord]);
    const open = order !== undefined;
    // An Undo lives as long as the row that offers it. A refusal can give one back after the section closed (R21).
    useEffect(() => {
        if (open) {
            return;
        }

        for (const held of state.undo) {
            store.command({ kind: 'discardUndo', id: held.id });
        }
    }, [store, open, state.undo]);
    // The only writer of the two refusals. The record can refuse a press long after it was made, and what then leaves
    // the page (the started line, the row's Pause) had the focus.
    const refused = useEffectEvent((refusal: RefusedTimer): void => {
        // A press made since keeps its focus: ask only where what the refusal takes away held it, or nothing did.
        const focused = focus.focusedId();
        const taken =
            refusal.kind === 'start'
                ? [TIMER_STARTED_FOCUS_ID]
                : [timerPrimaryFocusId(refusal.id), timerCancelFocusId(refusal.id)];
        const free = focused === null || taken.includes(focused);

        if (refusal.kind === 'restore') {
            setRefusedUndo((held) => new Set(held).add(refusal.id));

            if (open && free) {
                focus.request(timerPrimaryFocusId(refusal.id));
            }
        } else if (refusal.recipeId === recipeId) {
            setRefusedStep(refusal.stepIndex);

            if (free && refusal.stepIndex === step.stepIndex) {
                focus.request(TIMER_START_FOCUS_ID);
            }
        }
    });
    useEffect(
        () =>
            store.onRefused((refusal) => {
                refused(refusal);
            }),
        [store],
    );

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
        space: { width: doneWordsWidthOf(room), scale },
        language,
    };

    const rings = state.timers.some(({ kind }) => kind === 'ringing');

    // The hint belongs to the step it was shown on, and gives way when a timer rings or none is left.
    if (hintStep !== undefined && (hintStep !== step.stepIndex || rings || state.timers.length === 0)) {
        setHintStep(undefined);
    }

    // A refusal answers one press: once a place is free it does not come back by itself.
    if (state.timers.length < TIMER_LIMIT && (refusedStep !== undefined || refusedUndo.size > 0)) {
        setRefusedStep(undefined);
        setRefusedUndo(new Set<string>());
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

    const finish = finishQuestionOf(state.timers, recipeId, copy, locale);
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
        finish,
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

            if (store.getSnapshot().timers.length > 0) {
                focus.request(TIMER_SECTION_FOCUS_ID);
            } else {
                focusAfterGone();
            }
        },
        closeQuietly: () => {
            setOrder(undefined);
        },
        start: () => {
            if (offer.kind !== 'start') {
                return;
            }

            sound.prime();
            // A press with no touch (a screen reader) closes nothing by itself. The refused start is the same press.
            setOrder(undefined);
            const id = store.start({
                recipeId,
                stepIndex: step.stepIndex,
                stepDigest: step.stepDigest,
                label: undefined,
                origin: { kind: 'offer', lineIndex: offer.lineIndex ?? null },
                durationMs: offer.seconds * 1000,
            });

            if (id !== undefined && !hintShown && !open && !rings && !(press === 'tap' && scale >= NO_HINT_SCALE)) {
                setHintStep(step.stepIndex);
                setHintShown(true);
                // The record reports a failed write itself.
                void hintRecord.markShown();
            }

            if (id !== undefined) {
                // Start is gone: the line in its place takes the focus, which reads it (D201).
                focus.request(TIMER_STARTED_FOCUS_ID);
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
            // A refused Undo keeps this id: it is the row's Undo then, and the row's Pause otherwise.
            focus.request(timerPrimaryFocusId(id));
        },
        add: ({ id, run }) => {
            sound.prime();
            store.command({ kind: 'addTime', id, run, addMs: ADD_MS });
            focus.request(timerPrimaryFocusId(id));
        },
        stop: ({ id, run }) => {
            store.command({ kind: 'stop', id, run });

            if (store.getSnapshot().timers.length + store.getSnapshot().undo.length > 0) {
                focus.request(TIMER_TRAY_HEADING_FOCUS_ID);
            } else {
                focusAfterGone();
            }
        },
        stopAll: () => {
            // Each command leaves alone a timer it is not for, so all three go to each. The last one drops the Undo a
            // cancel holds, which the cook who finishes does not want.
            for (const { id, run } of finish?.timers ?? []) {
                store.command({ kind: 'cancel', id, run });
                store.command({ kind: 'stop', id, run });
                store.command({ kind: 'discardUndo', id });
            }
        },
    };
}
