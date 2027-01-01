'use client';

/**
 * @module @commise/features-recipes — `useCookMarks`: a screen's binding to the cook's marks on one recipe (blueprint
 * A13), kept in the cook's kept session (0003 KTD10). The server render and the first client render show no marks, and
 * the kept ones appear once the record is read.
 *
 * The store holds opaque tick keys (a line's content digest and ordinal, ADR-0096) and a step by index and digest. This
 * hook is the one place that translates between those and the POSITIONS and step numbers every render component sees.
 *
 * The step mark has one owner: once cooking has started it IS the session's step, which a tap moves and nothing clears
 * (0003 KTD1).
 *
 * @pattern Adapter — keys in the store, positions for the render
 */
import { cookingStepsOf, matchStep, stepDigestsOf, type IngredientLineDigestInput } from '@kitchensink/cooking-core';
import type { RecipeStep } from '@kitchensink/recipe-core';
import { useCallback, useMemo, useState } from 'react';

import { ingredientTickKeys, tickedPositions, type IngredientTickKey } from '../common/ingredientTickKey.js';
import { useKeptSession } from '../session/kept/KeptSessionContext.js';
import type { KeptCommand } from '../session/kept/keptCommands.js';
import type { KeptEntry } from '../session/kept/keptRecord.js';

interface AskedTick {
    readonly recipeId: string;
    readonly ticked: boolean;
}

const NOTHING_ASKED: ReadonlyMap<IngredientTickKey, AskedTick> = new Map();

/** What {@link useCookMarks} gives a screen. */
export interface CookMarksBinding {
    /** The positions, in the lines the hook was given, of the lines the cook has checked. */
    readonly checkedLines: ReadonlySet<number>;
    /** The step the cook is on, if any. */
    readonly currentStep: number | undefined;
    /** Whether any mark is set, which is when "Clear checks" is offered. */
    readonly hasMarks: boolean;
    /** Tick or untick the line at a position. A position no line has changes nothing. */
    readonly toggleLine: (position: number) => void;
    readonly toggleStep: (step: number) => void;
    readonly clear: () => void;
    /** Cooking mode's Clear ticks: removes every ingredient tick and keeps the current step. */
    readonly clearIngredientTicks: () => void;
    /** Cooking mode's Undo: adds these ticks back and removes none. */
    readonly restoreIngredientTicks: (positions: readonly number[]) => void;
}

/** The step mark an entry holds: the session's step, or the one marked before cooking. */
function markOf(entry: KeptEntry | undefined) {
    return entry?.kind === 'cooking' ? entry.step : entry?.pageStep;
}

/**
 * The cook's marks on one recipe.
 *
 * @param recipeId - The recipe.
 * @param lines - The recipe's stored, UNSCALED lines, in stored order. Scaled lines would key a tick to servings.
 * @param steps - The recipe's steps, in order.
 * @returns The marks and the commands over them.
 * @throws {Error} Outside a `RecipeServicesTree`, where no session would ever clear them.
 */
export function useCookMarks(
    recipeId: string,
    lines: readonly IngredientLineDigestInput[],
    steps: readonly Pick<RecipeStep, 'stepNumber' | 'instruction'>[],
): CookMarksBinding {
    const { kept, doc } = useKeptSession();
    const entry = doc?.entries[recipeId];
    const keys = useMemo(() => ingredientTickKeys(lines), [lines]);
    const digests = useMemo(() => stepDigestsOf(steps), [steps]);
    const cookingSteps = useMemo(() => cookingStepsOf(steps), [steps]);
    const ticks = entry?.ticks;
    // The store answers after its write, and a checkbox must change with the press: the tick asked for is shown until
    // then. Each press is its own object, so an earlier answer cannot drop a later one.
    const [asked, setAsked] = useState<ReadonlyMap<IngredientTickKey, AskedTick>>(NOTHING_ASKED);
    const checkedLines = useMemo(() => {
        const shown = new Set(ticks);

        for (const [line, press] of asked) {
            if (press.recipeId !== recipeId) {
                continue;
            }

            if (press.ticked) {
                shown.add(line);
            } else {
                shown.delete(line);
            }
        }

        return tickedPositions(keys, shown);
    }, [keys, ticks, asked, recipeId]);
    const mark = markOf(entry);
    const markedIndex = mark === undefined ? undefined : matchStep(mark, digests);
    const currentStep = markedIndex === undefined ? undefined : cookingSteps[markedIndex]?.stepNumber;

    const send = useCallback(
        (command: KeptCommand) => {
            // The store reports its own failures.
            return kept.dispatch(command).catch(() => undefined);
        },
        [kept],
    );

    /** The entry as the store holds it now, which may be newer than the one last rendered. */
    const entryNow = useCallback(() => {
        const snapshot = kept.getSnapshot();

        return snapshot.status === 'ready' ? snapshot.doc.entries[recipeId] : undefined;
    }, [kept, recipeId]);

    return {
        checkedLines,
        currentStep,
        // What the cook can clear: a stale key (its line was edited) is not seen, and a session keeps its step.
        hasMarks: checkedLines.size > 0 || (currentStep !== undefined && entry?.kind !== 'cooking'),
        toggleLine: useCallback(
            (position: number) => {
                const line = keys[position];

                // DD19: an index-bound guard is not dead code, because `noUncheckedIndexedAccess` is off.
                if (line !== undefined) {
                    const before = asked.get(line);
                    const ticked = !(before?.recipeId === recipeId
                        ? before.ticked
                        : (entryNow()?.ticks.includes(line) ?? false));
                    const press = { recipeId, ticked };

                    setAsked((current) => new Map(current).set(line, press));
                    void send({ type: 'tickPage', recipeId, line, ticked }).finally(() => {
                        setAsked((current) => {
                            if (current.get(line) !== press) {
                                return current;
                            }

                            const rest = new Map(current);
                            rest.delete(line);

                            return rest;
                        });
                    });
                }
            },
            [keys, asked, entryNow, send, recipeId],
        ),
        toggleStep: useCallback(
            (stepNumber: number) => {
                const index = cookingSteps.findIndex((step) => step.stepNumber === stepNumber);
                const digest = index < 0 ? undefined : digests[index];

                if (digest === undefined) {
                    return;
                }

                const current = entryNow();
                const marked = markOf(current);
                const same = marked !== undefined && matchStep(marked, digests) === index;

                void send({ type: 'setPageStep', recipeId, step: same ? undefined : { index, digest } });
            },
            [cookingSteps, digests, entryNow, send, recipeId],
        ),
        clear: useCallback(() => {
            setAsked(NOTHING_ASKED);
            void send({ type: 'clearPageMarks', recipeId });
        }, [send, recipeId]),
        clearIngredientTicks: useCallback(() => {
            setAsked(NOTHING_ASKED);
            void send({ type: 'clearPageTicks', recipeId });
        }, [send, recipeId]),
        restoreIngredientTicks: useCallback(
            (positions: readonly number[]) => {
                const restored: readonly IngredientTickKey[] = positions.flatMap((position) => {
                    const line = keys[position];

                    return line === undefined ? [] : [line];
                });

                if (restored.length > 0) {
                    void send({ type: 'restoreTicks', recipeId, lines: restored });
                }
            },
            [keys, send, recipeId],
        ),
    };
}
