'use client';

/**
 * @module @commise/features-recipes — the ingredient rows of the recipe page, grouped: a label over its run of lines, an
 * ungrouped recipe one list (`buildSpec.md` §6.1, F9). The ingredients card and the pinned list (owner ruling R1) draw the
 * SAME rows from this one component, so the two cannot disagree on a row, a group or a tick.
 */
import type { RecipeIngredientView } from '@kitchensink/recipe-core';
import type { FC, ReactNode } from 'react';

import { ingredientGroupRuns, withReviewAction } from './detailFacts.js';
import { IngredientCheckRow } from './IngredientCheckRow.js';

/** What {@link IngredientRuns} draws. */
export interface IngredientRunsProps {
    /** The lines, already scaled to the chosen servings. */
    readonly ingredients: readonly RecipeIngredientView[];
    /** The positions, in `ingredients`, of the ticked lines. */
    readonly checked: ReadonlySet<number>;
    /** Every line's food was removed from the catalog (the rows say so once, not on each line). */
    readonly allRemoved: boolean;
    /** Called with the position, in `ingredients`, of the line the cook pressed. */
    readonly onToggle: (position: number) => void;
    /**
     * The owner's review control for a line, by its position in `ingredients` (the stored order: scaling keeps it), or
     * `undefined` for a line with none. The row draws it beside its check control.
     */
    readonly reviewAction?: (position: number, ingredient: RecipeIngredientView) => ReactNode;
}

/**
 * The grouped ingredient rows. Props → JSX, no state of its own.
 *
 * @componentKind render
 */
export const IngredientRuns: FC<IngredientRunsProps> = ({
    ingredients,
    checked,
    allRemoved,
    onToggle,
    reviewAction,
}) => (
    <>
        {ingredientGroupRuns(
            ingredients.map((ingredient, position) => ({ ingredient, position, groupLabel: ingredient.groupLabel })),
        ).map((run, index) => (
            <div key={`${run.label ?? ''}-${String(index)}`} className="flex flex-col">
                {run.label !== undefined && <h3 className="px-4 pb-1 pt-4 text-caption text-ink-muted">{run.label}</h3>}
                <ul className="flex flex-col">
                    {run.lines.map(({ ingredient, position }, lineIndex) => (
                        <IngredientCheckRow
                            // The stored position, never `ingredientId`: two lines can share a food, and a duplicate key
                            // hands one row's state to the other. A tick is read and written by the same position.
                            key={position}
                            divided={lineIndex > 0}
                            ingredient={ingredient}
                            checked={checked.has(position)}
                            allRemoved={allRemoved}
                            onToggle={() => onToggle(position)}
                            {...withReviewAction(reviewAction?.(position, ingredient))}
                        />
                    ))}
                </ul>
            </div>
        ))}
    </>
);
