/**
 * @module Every change to the kept record, as a value (ADR-0094 section 6). The store runs a command
 * inside its exclusive section against the document as re-read, so a stale tab can never overwrite another tab's work.
 *
 * @pattern Command — a discriminated union applied by one pure reducer with an exhaustive switch (the Visitor).
 */
import {
    matchStep,
    matchStepStrict,
    isInvalidTimerDurationError,
    reduceTimer,
    type HeldTimer,
    type TimerCommand,
    type TimerRefusal,
} from '@kitchensink/cooking-core';

import type { IngredientTickKey } from '../../common/ingredientTickKey.js';
import { activeTimerOf, keptTimerOf } from './keptTimerAdapter.js';
import { sessionClock, timerClock } from './sessionClock.js';
import type { CookingEntry, KeptDocument, KeptEntry, KeptTimer, LineTickRef, StepMark } from './keptRecord.js';

/** The snapshot End keeps in memory for Undo (ADR-0094 section 2). */
export interface EndedSnapshot {
    readonly recipeId: string;
    readonly entry: CookingEntry;
    readonly timers: readonly KeptTimer[];
}

export type KeptCommand =
    | {
          readonly type: 'tickPage';
          readonly recipeId: string;
          readonly line: IngredientTickKey;
          readonly ticked: boolean;
      }
    /** The recipe page's and cooking mode's Clear ticks: the ingredient ticks go, the step stays. */
    | { readonly type: 'clearPageTicks'; readonly recipeId: string }
    /** The recipe page's Clear checks: the ticks and, before a session, the step mark, in one write. */
    | { readonly type: 'clearPageMarks'; readonly recipeId: string }
    /** Clear ticks' Undo: adds these ticks back and removes none. */
    | { readonly type: 'restoreTicks'; readonly recipeId: string; readonly lines: readonly IngredientTickKey[] }
    | { readonly type: 'setServings'; readonly recipeId: string; readonly servings: number }
    /**
     * A tap on the recipe page's step. Before cooking it sets the page's mark, and `undefined` removes it. In a session
     * it moves the session's step, and `undefined` does nothing. The reducer chooses, because only it sees the entry as
     * it is under the lock.
     */
    | { readonly type: 'setPageStep'; readonly recipeId: string; readonly step: StepMark | undefined }
    /** `servings` is the count to keep when the entry has none, which is "Cook it again" after Finish removed it. */
    | { readonly type: 'startSession'; readonly recipeId: string; readonly step: StepMark; readonly servings?: number }
    /** Resume's "Start from step 1": ends the session and starts a new one. */
    | { readonly type: 'resetSession'; readonly recipeId: string; readonly step: StepMark }
    | { readonly type: 'setStep'; readonly recipeId: string; readonly step: StepMark }
    /** Next: moves to `to` and records `mark`, only while the session is still on `from`, in one write. */
    | {
          readonly type: 'advanceStep';
          readonly recipeId: string;
          /** The stored step the screen drew from: the command does nothing once the record has left it. */
          readonly from: StepMark;
          /** The step the cook left, on the recipe the screen holds. */
          readonly mark: StepMark;
          readonly to: StepMark;
      }
    | { readonly type: 'tickLine'; readonly recipeId: string; readonly line: LineTickRef; readonly ticked: boolean }
    /** Keeps the recipe's timers (ADR-0094 section 2). */
    | { readonly type: 'finish'; readonly recipeId: string }
    /** Removes the entry and its timers. */
    | { readonly type: 'endSession'; readonly recipeId: string }
    /** Brings an End's entry and timers back. Refused whole when its timers would pass `limit`. */
    | { readonly type: 'restoreSession'; readonly snapshot: EndedSnapshot; readonly limit: number }
    /**
     * One reducer command on the record's timers as just re-read, so the limit, the ordinals and the rematch have one
     * owner (cooking-core) and the limit is read inside the lock. `undo` is the cook's held Undos, which the record does
     * not hold but whose number the reducer counts. The reducer's events are dropped: the caller tells the cook.
     */
    | { readonly type: 'timer'; readonly command: TimerCommand; readonly undo: readonly HeldTimer[] }
    /**
     * Moves a recipe's step, marks and line ticks onto the recipe's current steps (ADR-0094 section 9). Timers are not
     * moved here: the timer reducer moves them with its `rematch` command. Ingredient ticks are content keys, so they
     * are never moved or dropped here (ADR-0096).
     */
    | { readonly type: 'rebind'; readonly recipeId: string; readonly stepDigests: readonly string[] }
    | { readonly type: 'prune' };

export type KeptOutcome =
    | {
          readonly kind: 'applied';
          readonly doc: KeptDocument;
          /** What `endSession` removed, for its Undo. */
          readonly ended?: EndedSnapshot;
      }
    /** No write: a no-op, or a stale command dropped. */
    | { readonly kind: 'unchanged' }
    /** `startSession` over an existing cooking entry (ADR-0094 section 2): nothing written, open at this step. */
    | { readonly kind: 'joined'; readonly step: StepMark }
    /** A timer command the reducer declined (the limit, or a length no timer can have): nothing is written. */
    | { readonly kind: 'refused'; readonly reason: TimerRefusal | 'duration' };

const UNCHANGED: KeptOutcome = { kind: 'unchanged' };

const applied = (
    doc: KeptDocument,
    patch: Partial<Pick<KeptDocument, 'entries' | 'timers'>>,
): Extract<KeptOutcome, { kind: 'applied' }> => ({
    kind: 'applied',
    doc: { ...doc, ...patch, rev: doc.rev + 1 },
});

const withEntry = (doc: KeptDocument, recipeId: string, entry: KeptEntry): KeptDocument['entries'] => ({
    ...doc.entries,
    [recipeId]: entry,
});

function withoutEntry(entries: KeptDocument['entries'], recipeId: string): KeptDocument['entries'] {
    return Object.fromEntries(Object.entries(entries).filter(([id]) => id !== recipeId));
}

function rebindEntry(entry: KeptEntry, stepDigests: readonly string[]): KeptEntry {
    if (entry.kind === 'page' || stepDigests.length === 0) {
        return entry;
    }

    const step = matchStep(entry.step, stepDigests) ?? entry.step.index;
    const marks = entry.marks.flatMap((mark) => {
        const index = matchStepStrict(mark, stepDigests);

        return index === undefined ? [] : [{ index, digest: mark.digest }];
    });
    const lineTicks = entry.lineTicks.flatMap((tick) => {
        const stepIndex = matchStepStrict({ index: tick.stepIndex, digest: tick.stepDigest }, stepDigests);

        return stepIndex === undefined ? [] : [{ ...tick, stepIndex }];
    });

    // Two steps with the same words can land on the one that is left, so each mark and tick is kept once.
    return {
        ...entry,
        step: { index: step, digest: entry.step.digest },
        marks: uniqueBy(marks, sameMark),
        lineTicks: uniqueBy(lineTicks, sameTick),
    };
}

const uniqueBy = <T>(items: readonly T[], same: (a: T, b: T) => boolean): T[] =>
    items.filter((item, at) => items.findIndex((other) => same(other, item)) === at);

const sameMark = (a: StepMark, b: StepMark): boolean => a.index === b.index && a.digest === b.digest;

const sameTick = (a: LineTickRef, b: LineTickRef): boolean =>
    a.stepIndex === b.stepIndex && a.stepDigest === b.stepDigest && a.lineIndex === b.lineIndex;

function tickPage(doc: KeptDocument, c: Extract<KeptCommand, { type: 'tickPage' }>, now: string): KeptOutcome {
    const entry = doc.entries[c.recipeId];
    const ticks = entry?.ticks ?? [];

    if (ticks.includes(c.line) === c.ticked) {
        return UNCHANGED;
    }

    const next = c.ticked ? [...ticks, c.line] : ticks.filter((key) => key !== c.line);
    const updated: KeptEntry =
        entry === undefined ? { kind: 'page', ticks: next, lastTouch: now } : { ...entry, ticks: next, lastTouch: now };

    return applied(doc, { entries: withEntry(doc, c.recipeId, updated) });
}

/** Changes one entry of either kind, making a page entry where there is none, and stamps it. */
function onEntry(
    doc: KeptDocument,
    recipeId: string,
    now: string,
    change: (entry: KeptEntry) => KeptEntry | undefined,
): KeptOutcome {
    const next = change(doc.entries[recipeId] ?? { kind: 'page', ticks: [], lastTouch: now });

    return next === undefined
        ? UNCHANGED
        : applied(doc, { entries: withEntry(doc, recipeId, { ...next, lastTouch: now }) });
}

function setPageStep(entry: KeptEntry, step: StepMark | undefined): KeptEntry | undefined {
    if (entry.kind === 'cooking') {
        return step === undefined || sameMark(entry.step, step) ? undefined : { ...entry, step };
    }

    if (step !== undefined) {
        return { ...entry, pageStep: step };
    }

    if (entry.pageStep === undefined) {
        return undefined;
    }

    // An undefined field is not written: the record is JSON.
    return { ...entry, pageStep: undefined };
}

function clearPageMarks(entry: KeptEntry): KeptEntry | undefined {
    const unmarked = setPageStep(entry, undefined);

    if (unmarked === undefined && entry.ticks.length === 0) {
        return undefined;
    }

    return { ...(unmarked ?? entry), ticks: [] };
}

function startSession(
    doc: KeptDocument,
    { recipeId, step, servings }: Extract<KeptCommand, { readonly type: 'startSession' }>,
    now: string,
): KeptOutcome {
    const entry = Object.hasOwn(doc.entries, recipeId) ? doc.entries[recipeId] : undefined;

    if (entry?.kind === 'cooking') {
        return { kind: 'joined', step: entry.step };
    }

    const started: KeptEntry = {
        kind: 'cooking',
        step,
        marks: [],
        lineTicks: [],
        ticks: entry?.ticks ?? [],
        ...((entry?.servings ?? servings) === undefined ? {} : { servings: entry?.servings ?? servings }),
        lastTouch: now,
    };

    return applied(doc, { entries: withEntry(doc, recipeId, started) });
}

function resetSession(doc: KeptDocument, recipeId: string, step: StepMark, now: string): KeptOutcome {
    const started: KeptEntry = { kind: 'cooking', step, marks: [], lineTicks: [], ticks: [], lastTouch: now };

    return applied(doc, {
        entries: withEntry(doc, recipeId, started),
        timers: doc.timers.filter((t) => t.recipeId !== recipeId),
    });
}

function onCooking(
    doc: KeptDocument,
    recipeId: string,
    change: (entry: CookingEntry) => CookingEntry | undefined,
): KeptOutcome {
    const entry = doc.entries[recipeId];
    const next = entry?.kind === 'cooking' ? change(entry) : undefined;

    return next === undefined ? UNCHANGED : applied(doc, { entries: withEntry(doc, recipeId, next) });
}

/** The record's timers after the reducer changed them: each stored timer keeps what only the record held. */
function storedTimers(
    doc: KeptDocument,
    result: ReturnType<typeof reduceTimer>,
    priors: readonly KeptTimer[] = doc.timers,
): readonly KeptTimer[] {
    const priorOf = new Map(priors.map((t) => [t.id, t]));

    return result.state.timers.map((timer) => keptTimerOf(timer, priorOf.get(timer.id)));
}

/**
 * A silence is the cook hearing that timer, so the record says so. Stamped here, from the command: the restore rule
 * makes the same change to a ringing timer that nobody heard.
 *
 * @param doc - The record before the command: a timer it already holds as ended-away is not stamped again.
 * @param timers - The timers after the command.
 * @param command - Stamps only for `silence`, with its `nowMs`.
 * @returns `timers`, with the silenced one stamped.
 */
function stampHeard(doc: KeptDocument, timers: readonly KeptTimer[], command: TimerCommand): readonly KeptTimer[] {
    if (command.kind !== 'silence') {
        return timers;
    }

    const wasAway = doc.timers.some((t) => t.id === command.id && t.state === 'endedAway');

    return timers.map((t) =>
        !wasAway && t.id === command.id && t.state === 'endedAway'
            ? { ...t, announcedAt: new Date(command.nowMs).toISOString() }
            : t,
    );
}

/**
 * The reducer's answer for the timers in the record, or the refusal outcome. The reducer throws for a length no timer
 * can have (a second tab added time to a timer already near 24 h), and a refusal here is an outcome, never a throw, so
 * a stale command can neither lose the caller's write nor block the commands parked behind it on replay.
 */
function reduceOrRefuse(
    state: Parameters<typeof reduceTimer>[0],
    command: TimerCommand,
): { readonly result: ReturnType<typeof reduceTimer> } | { readonly refusal: KeptOutcome } {
    try {
        const result = reduceTimer(state, command);

        return result.refused === undefined ? { result } : { refusal: { kind: 'refused', reason: result.refused } };
    } catch (error) {
        if (isInvalidTimerDurationError(error)) {
            return { refusal: { kind: 'refused', reason: 'duration' } };
        }

        throw error;
    }
}

/**
 * The entries after a timer command: what the cook does to a timer keeps that recipe's session alive (S4a R5), what
 * the clock does (a ring, the restore rule, a rematch) does not. No entry is ever made here.
 */
function touchedByTimer(doc: KeptDocument, command: TimerCommand): KeptDocument['entries'] {
    switch (command.kind) {
        case 'start':
        case 'pause':
        case 'resume':
        case 'stop':
        case 'silence':
        case 'cancel':
        // falls through

        case 'addTime': {
            const recipeId =
                command.kind === 'start' ? command.recipeId : doc.timers.find((t) => t.id === command.id)?.recipeId;
            const entry = recipeId === undefined ? undefined : doc.entries[recipeId];

            return recipeId === undefined || entry === undefined
                ? doc.entries
                : withEntry(doc, recipeId, { ...entry, lastTouch: new Date(command.nowMs).toISOString() });
        }

        // None of these is an act of the cook; the phone's alert, shown or not, included.
        case 'discardUndo':
        case 'restore':
        case 'readmit':
        case 'settleAway':
        case 'alerted':
        case 'alertMissed':
        case 'ring':
        case 'rematch':
            return doc.entries;
    }
}

function timerCommand(doc: KeptDocument, c: Extract<KeptCommand, { type: 'timer' }>): KeptOutcome {
    const state = { timers: doc.timers.map(activeTimerOf), undo: c.undo };
    const reduced = reduceOrRefuse(state, c.command);

    if ('refusal' in reduced) {
        return reduced.refusal;
    }

    const { result } = reduced;

    return result.state.timers === state.timers
        ? UNCHANGED
        : applied(doc, {
              entries: touchedByTimer(doc, c.command),
              timers: stampHeard(doc, storedTimers(doc, result), c.command),
          });
}

function restoreSession(
    doc: KeptDocument,
    c: Extract<KeptCommand, { type: 'restoreSession' }>,
    now: string,
): KeptOutcome {
    const { snapshot } = c;
    const existing = doc.entries[snapshot.recipeId];

    if (existing?.kind === 'cooking') {
        return UNCHANGED;
    }

    const nowMs = Date.parse(now);
    // The reducer applies the limit, the numbers and a timer that ended meanwhile; a refusal refuses the whole Undo,
    // entry included, so the cook never gets half of an End back.
    const reduced = reduceOrRefuse(
        { timers: doc.timers.map(activeTimerOf), undo: [] },
        { kind: 'readmit', timers: snapshot.timers.map(activeTimerOf), limit: c.limit, nowMs },
    );

    if ('refusal' in reduced) {
        return reduced.refusal;
    }

    const { result } = reduced;

    let entry: CookingEntry = snapshot.entry;

    if (existing !== undefined) {
        const existingLater = Date.parse(existing.lastTouch) > Date.parse(entry.lastTouch);
        const servings = (existingLater ? existing : entry).servings ?? (existingLater ? entry : existing).servings;
        const { servings: _drop, ...rest } = entry;

        entry = {
            ...rest,
            ticks: [...new Set([...entry.ticks, ...existing.ticks])],
            ...(servings === undefined ? {} : { servings }),
            lastTouch: existingLater ? existing.lastTouch : entry.lastTouch,
        };
    }

    return applied(doc, {
        entries: withEntry(doc, snapshot.recipeId, entry),
        timers: storedTimers(doc, result, [...doc.timers, ...snapshot.timers]),
    });
}

function prune(doc: KeptDocument, now: string): KeptOutcome {
    const ended = new Set(
        Object.entries(doc.entries)
            .filter(
                ([id, entry]) =>
                    sessionClock(
                        entry,
                        doc.timers.filter((t) => t.recipeId === id),
                        now,
                    ) === 'ended',
            )
            .map(([id]) => id),
    );
    const entries = Object.fromEntries(Object.entries(doc.entries).filter(([id]) => !ended.has(id)));
    const timers = doc.timers.filter((t) => {
        if (ended.has(t.recipeId) && doc.entries[t.recipeId]?.kind === 'cooking') {
            return false;
        }

        return timerClock(t, entries[t.recipeId]?.kind === 'cooking', now) === 'kept';
    });

    return ended.size === 0 && timers.length === doc.timers.length ? UNCHANGED : applied(doc, { entries, timers });
}

function rebind(doc: KeptDocument, c: Extract<KeptCommand, { type: 'rebind' }>): KeptOutcome {
    const entry = doc.entries[c.recipeId];
    const entries = entry === undefined ? doc.entries : withEntry(doc, c.recipeId, rebindEntry(entry, c.stepDigests));

    // Both sides are built in the same key order, so string equality means no change.
    return JSON.stringify(entries) === JSON.stringify(doc.entries) ? UNCHANGED : applied(doc, { entries });
}

/**
 * Applies one change to the document as just re-read.
 *
 * @param doc - The document as just re-read.
 * @param command - The change.
 * @param now - ISO instant from the injected clock.
 * @returns `applied` with the new document at `rev + 1`, or why nothing was written. Pure.
 */
export function applyKeptCommand(doc: KeptDocument, command: KeptCommand, now: string): KeptOutcome {
    switch (command.type) {
        case 'tickPage':
            return tickPage(doc, command, now);
        case 'clearPageTicks':
            return onEntry(doc, command.recipeId, now, (e) => (e.ticks.length === 0 ? undefined : { ...e, ticks: [] }));
        case 'clearPageMarks':
            return onEntry(doc, command.recipeId, now, clearPageMarks);
        case 'restoreTicks':
            return onEntry(doc, command.recipeId, now, (e) => {
                const missing = command.lines.filter((line) => !e.ticks.includes(line));

                return missing.length === 0 ? undefined : { ...e, ticks: [...e.ticks, ...missing] };
            });
        case 'setServings':
            return onEntry(doc, command.recipeId, now, (e) =>
                e.servings === command.servings ? undefined : { ...e, servings: command.servings },
            );
        case 'setPageStep':
            return onEntry(doc, command.recipeId, now, (e) => setPageStep(e, command.step));
        case 'startSession':
            return startSession(doc, command, now);
        case 'resetSession':
            return resetSession(doc, command.recipeId, command.step, now);
        case 'setStep':
            return onCooking(doc, command.recipeId, (e) => ({ ...e, step: command.step, lastTouch: now }));
        case 'advanceStep':
            return onCooking(doc, command.recipeId, (e) =>
                e.step.index === command.from.index && e.step.digest === command.from.digest
                    ? {
                          ...e,
                          step: command.to,
                          marks: [...e.marks.filter((mark) => !sameMark(mark, command.mark)), command.mark],
                          lastTouch: now,
                      }
                    : undefined,
            );
        case 'tickLine':
            return onCooking(doc, command.recipeId, (e) => {
                const has = e.lineTicks.some((t) => sameTick(t, command.line));

                if (has === command.ticked) {
                    return undefined;
                }

                const lineTicks = command.ticked
                    ? [...e.lineTicks, command.line]
                    : e.lineTicks.filter((t) => !sameTick(t, command.line));

                return { ...e, lineTicks, lastTouch: now };
            });
        case 'finish':
            return doc.entries[command.recipeId]?.kind === 'cooking'
                ? applied(doc, { entries: withoutEntry(doc.entries, command.recipeId) })
                : UNCHANGED;

        case 'endSession': {
            const ended = snapshotForEnd(doc, command.recipeId);

            return ended === undefined
                ? UNCHANGED
                : {
                      ...applied(doc, {
                          entries: withoutEntry(doc.entries, command.recipeId),
                          timers: doc.timers.filter((t) => t.recipeId !== command.recipeId),
                      }),
                      ended,
                  };
        }

        case 'restoreSession':
            return restoreSession(doc, command, now);
        case 'timer':
            return timerCommand(doc, command);
        case 'rebind':
            return rebind(doc, command);
        case 'prune':
            return prune(doc, now);
    }
}

/**
 * Captures what End removes, for Undo.
 *
 * @param doc - The document.
 * @param recipeId - The recipe being ended.
 * @returns What Undo needs to bring the entry and its timers back, or `undefined` unless the recipe has a `cooking`
 * entry (End only ever ends a session).
 */
function snapshotForEnd(doc: KeptDocument, recipeId: string): EndedSnapshot | undefined {
    const entry = doc.entries[recipeId];

    if (entry?.kind !== 'cooking') {
        return undefined;
    }

    return { recipeId, entry, timers: doc.timers.filter((t) => t.recipeId === recipeId) };
}
