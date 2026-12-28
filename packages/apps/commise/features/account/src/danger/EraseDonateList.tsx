/**
 * @module @commise/features-account/danger — `EraseDonateList` (web): the recipes a cook may keep public, as
 * checkboxes, or the line that says there are none.
 */
import { useMessages } from '@commise/i18n/react';
import type { FC } from 'react';

import { accountDangerMessages } from './messages.js';
import type { DonateListProps } from './model.js';

/**
 * The list.
 *
 * @componentKind render
 */
export const EraseDonateList: FC<DonateListProps> = ({ recipes, selectedRecipeIds, onToggleRecipe }) => {
    const { erase } = useMessages(accountDangerMessages);
    const selected = new Set(selectedRecipeIds);

    return recipes.length === 0 ? (
        <p className="text-meta text-ink-muted">{erase.donateEmpty}</p>
    ) : (
        <ul className="flex flex-col gap-1">
            {recipes.map((recipe) => (
                <li key={recipe.id}>
                    <label className="flex items-center gap-2 text-body text-ink">
                        <input
                            type="checkbox"
                            checked={selected.has(recipe.id)}
                            onChange={() => {
                                onToggleRecipe(recipe.id);
                            }}
                        />
                        {recipe.title}
                    </label>
                </li>
            ))}
        </ul>
    );
};
