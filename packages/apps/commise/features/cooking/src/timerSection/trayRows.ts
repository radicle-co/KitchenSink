/**
 * @module trayRows — the rows of the open section: one per timer and one per held Undo, in an order that does not change
 * while the section is open (R20, KTD10).
 *
 * @pattern Presentation Model — the rows are props to JSX; every decision about what they say is made here
 */
import { fillTemplate } from '@commise/i18n';
import { isWaitingForCook, TIMER_LIMIT, timeLeftFraction, timeLeftMs, timerOrder } from '@kitchensink/cooking-core';
import type { ActiveTimer, CatalogLanguage, TimerState } from '@kitchensink/cooking-core';

import type { CookingRecipe } from '../cookingViewProps.js';
import type { CookingMessages } from '../messages.js';
import { timerNameOf } from '../timer/timerCopy.js';
import type { TimerStep } from '../timer/timerCopy.js';
import { timerStepOf } from '../timer/timerStep.js';
import { doneRow } from './doneRow.js';
import type { DoneRowSpace, DoneWords } from './doneRow.js';
import type { TimerSectionMessages } from './timerSectionMessages.js';
import { agoText, spokenTimeLeft, timeText } from './timeText.js';

/** A recipe a timer belongs to, as a read gives it. */
export interface TimerRecipe {
    readonly title: string;
    readonly steps: CookingRecipe['steps'];
}

/** What every view of the timers is made from. */
export interface TimerViewInput {
    readonly state: TimerState;
    /** The recipe now open. */
    readonly recipeId: string;
    /** Any recipe by its id, or `undefined` while it cannot be read. */
    readonly recipeOf: (recipeId: string) => TimerRecipe | undefined;
    readonly nowMs: number;
    readonly copy: TimerSectionMessages;
    readonly cooking: Pick<CookingMessages, 'alarm' | 'duration' | 'timer'>;
    readonly locale: string;
}

/** Who a timer is: its name, its step, and its recipe's name when that is not the open one. */
export interface TimerIdentity {
    readonly name: string;
    /** The name is "Step {n}", which already says the step. */
    readonly isFallback: boolean;
    readonly step: TimerStep;
    readonly recipe: string | undefined;
}

/**
 * The name and place of a timer.
 *
 * @param timer - Any timer, live or held.
 * @param input - The open recipe, the recipe read and the copy.
 * @returns Who the timer is. Pure.
 */
export function timerIdentityOf(
    timer: ActiveTimer,
    { recipeId, recipeOf, copy, cooking }: TimerViewInput,
): TimerIdentity {
    const recipe = recipeOf(timer.recipeId);
    const step = timerStepOf(timer, recipe && { id: timer.recipeId, steps: recipe.steps });
    const { text, isFallback } = timerNameOf(timer, step, cooking.timer);

    return {
        name: text,
        isFallback,
        step,
        recipe: timer.recipeId === recipeId ? undefined : (recipe?.title ?? copy.tray.anotherRecipe),
    };
}

/** Where a row says its timer is: a step of this recipe, or another recipe, which the row links to. */
export type TimerPlace =
    | { readonly kind: 'step'; readonly label: string | undefined; readonly step: number }
    | { readonly kind: 'recipe'; readonly label: string; readonly recipeId: string };

/** What every row holds. */
interface RowBase {
    readonly id: string;
    /** The run the row was drawn for, so a press on a stale row is harmless. */
    readonly run: number;
    readonly name: string;
    readonly place: TimerPlace;
    readonly spoken: string;
}

/** One row of the open section, by what its timer is doing. */
export type TrayRow = RowBase &
    (
        | { readonly kind: 'running' | 'paused'; readonly time: string; readonly fraction: number }
        | { readonly kind: 'cancelled'; readonly refusal: string | undefined }
        | { readonly kind: 'done'; readonly ago: string; readonly words: DoneWords }
    );

/** What the rows are made from, besides what every view reads. */
export interface TrayRowsInput extends TimerViewInput {
    /** The ids in the order they stood when the section opened, or `undefined` to sort anew. */
    readonly order: readonly string[] | undefined;
    /** The held timers whose Undo was refused at the limit. */
    readonly refused: ReadonlySet<string>;
    /** The room of a done row's words. */
    readonly space: DoneRowSpace;
    readonly language: CatalogLanguage | undefined;
}

/** Every live and held timer, in the frozen order when there is one, with new timers last. */
function inOrder({ state, order }: TrayRowsInput): readonly { timer: ActiveTimer; held: boolean }[] {
    const live = new Map(state.timers.map((timer) => [timer.id, { timer, held: false }]));
    const held = new Map(state.undo.map((timer) => [timer.id, { timer, held: true }]));
    const sorted = timerOrder(state).flatMap((entry) => {
        const found = entry.kind === 'live' ? live.get(entry.timer.id) : held.get(entry.id);

        return found === undefined ? [] : [found];
    });

    const placeOf = (id: string): number => {
        const at = order?.indexOf(id) ?? -1;

        return at === -1 ? (order?.length ?? 0) : at;
    };

    sorted.sort((a, b) => placeOf(a.timer.id) - placeOf(b.timer.id));

    return sorted;
}

/** The words under the name: the step, or the other recipe. */
function placeOf(timer: ActiveTimer, who: TimerIdentity, { copy }: TrayRowsInput): TimerPlace {
    const paused = timer.kind === 'paused';

    if (who.recipe !== undefined) {
        return {
            kind: 'recipe',
            label: paused ? fillTemplate(copy.tray.pausedRecipe, { recipe: who.recipe }) : who.recipe,
            recipeId: timer.recipeId,
        };
    }

    const n = who.step.number;

    if (who.isFallback) {
        return { kind: 'step', label: paused ? copy.tray.paused : undefined, step: n };
    }

    return { kind: 'step', label: fillTemplate(paused ? copy.tray.pausedStep : copy.tray.step, { n }), step: n };
}

/** A row's spoken name: what the timer does, then where it is, unless the name says that already. */
function spokenOf(words: string, who: TimerIdentity, { copy }: TrayRowsInput): string {
    const place =
        who.recipe ?? (who.isFallback ? undefined : fillTemplate(copy.tray.spokenStep, { n: who.step.number }));

    return place === undefined ? words : `${words}, ${place}`;
}

/** One timer's row. */
function rowOf({ timer, held }: { timer: ActiveTimer; held: boolean }, input: TrayRowsInput): TrayRow {
    const { nowMs, copy, cooking, locale, language, space } = input;
    const who = timerIdentityOf(timer, input);
    const { name } = who;
    const base = { id: timer.id, run: timer.run, name, place: placeOf(timer, who, input) };

    if (held) {
        return {
            ...base,
            kind: 'cancelled',
            spoken: spokenOf(fillTemplate(copy.tray.cancelledRow, { name }), who, input),
            refusal:
                input.refused.has(timer.id) && input.state.timers.length >= TIMER_LIMIT
                    ? fillTemplate(copy.tray.limitUndo, { count: TIMER_LIMIT })
                    : undefined,
        };
    }

    if (isWaitingForCook(timer)) {
        const ago = agoText(nowMs - timer.endedAt, copy.ago);

        return {
            ...base,
            kind: 'done',
            spoken: spokenOf(fillTemplate(copy.tray.doneRow, { name }), who, input),
            ago: ago === undefined ? copy.tray.doneJustNow : fillTemplate(copy.tray.doneAgo, { ago }),
            words: doneRow({ timer, step: who.step, space, copy: cooking, language }),
        };
    }

    const left = timeLeftMs(timer, nowMs);
    const remaining = spokenTimeLeft(left, cooking.duration, locale);
    const template = timer.kind === 'paused' ? copy.tray.pausedRow : copy.tray.running;

    return {
        ...base,
        kind: timer.kind,
        spoken: spokenOf(fillTemplate(template, { name, remaining }), who, input),
        time: timeText(left, cooking.duration),
        fraction: timeLeftFraction(timer, nowMs),
    };
}

/**
 * The rows of the open section.
 *
 * @param input - The timer state, the frozen order, the recipes, the clock and the copy.
 * @returns One row per live timer and held Undo. Pure.
 */
export function trayRows(input: TrayRowsInput): readonly TrayRow[] {
    return inOrder(input).map((entry) => rowOf(entry, input));
}
