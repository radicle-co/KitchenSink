'use client';

/**
 * @module useCookingSession — the cook's one session, as a hook the web and native screens share.
 *
 * The hook holds NO rule: the steps and their lines, the ticks and the focus come from cooking-core, and where the
 * cook is comes from the kept record (ADR-0094), so a reload opens at the same step with the same lines ticked.
 * Opening cooking mode starts the session, or joins the kept one; every later command over an ended session does
 * nothing, so a stale tab cannot bring it back. The recipe is read ONCE: the steps are
 * split when the screen opens, so a background refetch cannot change the steps or lines under the cook. The screen-on
 * hold is `useCookingKeepAwake`'s.
 *
 * @pattern Headless hook — state and commands for two thin screens
 */
import {
    allLinesTicked,
    cookingStepsOf,
    focusLineIndex,
    InvalidTotalStepsError,
    isLineTicked,
    linePlace,
    matchStep,
    matchStepStrict,
    stepDigestsOf,
    stepPlace,
    tickedLineCount,
    type CookingStep,
    type LinePlace,
    type LineTicks,
    type SessionStatus,
    type StepPlace,
} from '@kitchensink/cooking-core';
import { useKeptSession } from '@commise/features-recipes/session';
import { useCallback, useEffect, useState } from 'react';

/** The recipe's steps as the hook reads them: the recipe's own step number and text. */
type RecipeSteps = Parameters<typeof cookingStepsOf>[0];

/** What opens a session. */
export interface UseCookingSessionInput {
    /** The recipe being cooked. */
    readonly recipeId: string;
    /** The recipe's steps. Read once, when the session opens. At least one must have text. */
    readonly steps: RecipeSteps;
}

/** What the hook hands a screen. */
export interface UseCookingSessionResult {
    /** True until the kept session has answered the start, so no screen draws a step it may not be on. */
    readonly loading: boolean;
    /** The steps the cook walks: only steps with text, each split into lines. */
    readonly steps: readonly CookingStep[];
    /** The current step. */
    readonly step: CookingStep;
    /** Where the cook is: 1-based, with the neighbours Back and Next lead to. `previous` null means Back leaves. */
    readonly place: StepPlace;
    /** `complete` once Next was pressed on the last step: the Done screen. */
    readonly status: SessionStatus;
    /** How many lines the current step has. */
    readonly lineCount: number;
    /** The focus line (the first unticked), or `null` when every line is ticked. */
    readonly focusLine: number | null;
    /** "Line n of m" for the focus line, or `null` when it is not shown. */
    readonly focusPlace: LinePlace | null;
    /** How many lines of the current step are ticked. */
    readonly tickedCount: number;
    /** Whether every line of the current step is ticked (next coming). */
    readonly everyLineTicked: boolean;
    /** Whether one line of the current step is ticked. */
    readonly isTicked: (lineIndex: number) => boolean;
    /** Tick a line of the current step. */
    readonly tick: (lineIndex: number) => void;
    /** Untick a line of the current step. */
    readonly untick: (lineIndex: number) => void;
    /** The next step, or Done from the last. */
    readonly next: () => void;
    /** The previous step. On step 1 it stays: the screen leaves to the recipe when `place.previous` is null. */
    readonly back: () => void;
    /** Start again from step 1 with no line ticked. */
    readonly cookAgain: () => void;
}

/**
 * The recipe as the screen opened it: its cooking steps and the digest each saved position is matched against.
 *
 * @param steps - The recipe's steps.
 * @returns Both, aligned index for index. Pure.
 * @throws {InvalidTotalStepsError} When no step has text.
 */
function open(steps: RecipeSteps): { readonly steps: readonly CookingStep[]; readonly digests: readonly string[] } {
    const cooking = cookingStepsOf(steps);

    if (cooking.length === 0) {
        throw new InvalidTotalStepsError(0);
    }

    return { steps: cooking, digests: stepDigestsOf(steps) };
}

/**
 * The cook's session over a recipe's steps.
 *
 * @param input - The recipe and its steps.
 * @returns The state to draw and the commands behind it.
 * @sideEffect Reads the kept record and writes the cook's moves and ticks to it.
 * @throws {InvalidTotalStepsError} When no step has text. The screen decides `noSteps` before it mounts this.
 */
export function useCookingSession(input: UseCookingSessionInput): UseCookingSessionResult {
    const { recipeId } = input;
    const { kept, doc } = useKeptSession();
    const [{ steps, digests }] = useState(() => open(input.steps));
    // Finish removes the kept entry, so Done lives only as long as the screen.
    const [done, setDone] = useState(false);
    const [started, setStarted] = useState(false);
    const stored = doc?.entries[recipeId];
    const live = stored?.kind === 'cooking' ? stored : undefined;
    const ready = doc !== undefined;
    // Another tab may end the session: this one keeps showing where it was. A record that stops being readable belongs
    // to a cook who left, so what was shown goes with it.
    const [shown, setShown] = useState(live);

    if (live !== undefined && live !== shown) {
        setShown(live);
    } else if (!ready && (shown !== undefined || started)) {
        setShown(undefined);
        setStarted(false);
    }

    const entry = live ?? shown;
    const stepIndex = entry === undefined ? 0 : (matchStep(entry.step, digests) ?? 0);
    const step = steps[stepIndex];
    // Only the ticks whose step still reads the same. `stored` is the record's own reference, which an untick names:
    // another tab may hold the recipe after an edit, where the same step has another index.
    const lineTicks = (entry?.lineTicks ?? []).flatMap((stored) => {
        const at = matchStepStrict({ index: stored.stepIndex, digest: stored.stepDigest }, digests);

        return at === undefined ? [] : [{ stepIndex: at, lineIndex: stored.lineIndex, stored }];
    });
    const ticks: LineTicks = { ticked: lineTicks };
    const lineCount = step.lines.length;
    const focusLine = focusLineIndex(ticks, stepIndex, steps);
    const status: SessionStatus = done ? 'complete' : 'cooking';

    const start = useCallback(
        () => kept.dispatch({ type: 'startSession', recipeId, step: { index: 0, digest: digests[0] } }),
        [kept, recipeId, digests],
    );

    // Opening cooking mode starts or joins the session: a day-old one is pruned first, and the rebind moves its
    // positions onto today's steps, which the owner may have changed. Each is a no-op when there is nothing to do.
    useEffect(() => {
        if (!ready) {
            return;
        }

        void kept.dispatch({ type: 'prune' });
        void start();
        void kept.dispatch({ type: 'rebind', recipeId, stepDigests: digests }).finally(() => setStarted(true));
    }, [kept, recipeId, digests, ready, start]);

    const setTick = (lineIndex: number, ticked: boolean): void => {
        // The record takes any line number, so a line this step has not got stops here.
        if (lineIndex >= lineCount) {
            return;
        }

        const drawn = lineTicks.find((tick) => tick.stepIndex === stepIndex && tick.lineIndex === lineIndex);
        const here = { stepIndex, stepDigest: digests[stepIndex], lineIndex };
        const line = ticked ? here : (drawn?.stored ?? here);
        void kept.dispatch({ type: 'tickLine', recipeId, line, ticked });
    };

    const isTicked = (lineIndex: number): boolean => isLineTicked(ticks, { stepIndex, lineIndex });
    const tick = (lineIndex: number): void => setTick(lineIndex, true);
    const untick = (lineIndex: number): void => setTick(lineIndex, false);

    const next = (): void => {
        if (done) {
            return;
        }

        if (stepIndex === steps.length - 1) {
            void kept.dispatch({ type: 'finish', recipeId });
            setDone(true);

            return;
        }

        void kept.dispatch({
            type: 'advanceStep',
            recipeId,
            from: entry?.step ?? { index: 0, digest: digests[0] },
            mark: { index: stepIndex, digest: digests[stepIndex] },
            to: { index: stepIndex + 1, digest: digests[stepIndex + 1] },
        });
    };

    const back = (): void => {
        const index = Math.max(stepIndex - 1, 0);
        void kept.dispatch({ type: 'setStep', recipeId, step: { index, digest: digests[index] } });
    };

    const cookAgain = (): void => {
        // Finish may still be on its way to storage, so Done stays until the new session is written: the old entry's
        // step is never drawn. A start that fails leaves Done, where the cook can press again.
        // Finish removed the entry and its servings with it: the count the cook chose is written again, unless one has
        // been chosen since.
        const servings = entry?.servings;
        void start()
            .then(async (outcome) => {
                if (
                    servings !== undefined &&
                    outcome.kind === 'applied' &&
                    outcome.doc.entries[recipeId]?.servings === undefined
                ) {
                    await kept.dispatch({ type: 'setServings', recipeId, servings });
                }
            })
            .then(() => setDone(false));
    };

    return {
        loading: !started || !ready,
        steps,
        step,
        place: stepPlace(stepIndex, steps),
        status,
        lineCount,
        focusLine,
        focusPlace: focusLine === null ? null : linePlace(focusLine, step),
        tickedCount: tickedLineCount(ticks, stepIndex),
        everyLineTicked: allLinesTicked(ticks, stepIndex, steps),
        isTicked,
        tick,
        untick,
        next,
        back,
        cookAgain,
    };
}
