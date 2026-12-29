/**
 * @module @commise/features-account/danger — `EraseDonateList` (web): the recipes a cook may keep public, as
 * checkboxes, or the line that says there are none.
 */
import { useMessages } from '@commise/i18n/react';
import { CheckBoxGlyph } from '@commise/ui/check-box-glyph';
import { FOCUS_RING_CLASS } from '@commise/ui/focus-ring';
import { PRESS_FILL_CLASS } from '@commise/ui/surface-tone';
import type { FC } from 'react';

import { accountDangerMessages } from './messages.js';
import type { DonateListProps } from './model.js';

/**
 * The list.
 *
 * @componentKind render
 */
export const EraseDonateList: FC<DonateListProps> = ({
    recipes,
    selectedRecipeIds,
    onToggleRecipe,
    disabled = false,
}) => {
    const { erase } = useMessages(accountDangerMessages);
    const selected = new Set(selectedRecipeIds);

    return recipes.length === 0 ? (
        <p className="text-meta text-ink-muted">{erase.donateEmpty}</p>
    ) : (
        <ul className="flex flex-col gap-1">
            {recipes.map((recipe) => {
                const checked = selected.has(recipe.id);

                return (
                    <li key={recipe.id} className="-mx-[8px]">
                        {/* `aria-disabled`, never `disabled`: the Tab key still reaches a locked row. */}
                        <button
                            type="button"
                            role="checkbox"
                            aria-checked={checked}
                            aria-disabled={disabled}
                            onClick={() => {
                                if (!disabled) {
                                    onToggleRecipe(recipe.id);
                                }
                            }}
                            className={`flex min-h-11 w-full items-start gap-3 rounded-md px-[8px] py-2 text-start ${disabled ? 'cursor-default' : PRESS_FILL_CLASS.pointer} ${FOCUS_RING_CLASS.inset}`}
                        >
                            <CheckBoxGlyph checked={checked} disabled={disabled} textRole="body" />
                            <span
                                className={`min-w-0 flex-1 break-words text-body ${disabled && !checked ? 'text-ink-muted' : 'text-ink'}`}
                            >
                                {recipe.title}
                            </span>
                        </button>
                    </li>
                );
            })}
        </ul>
    );
};
