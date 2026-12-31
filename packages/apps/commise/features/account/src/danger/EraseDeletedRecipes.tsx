/**
 * @module @commise/features-account/danger — `EraseDeletedRecipes` (web): "These will be deleted", with one sentence
 * over each reason's recipes. Plain text, nothing focusable, stated before the phrase is typed. Draws nothing for no
 * group.
 */
import { pluralOf } from '@commise/i18n';
import { useLocale, useMessages } from '@commise/i18n/react';
import { useId, type FC } from 'react';

import { accountDangerMessages } from './messages.js';
import type { DeletedRecipesProps } from './model.js';

/**
 * The block.
 *
 * @componentKind render
 */
export const EraseDeletedRecipes: FC<DeletedRecipesProps> = ({ groups }) => {
    const { erase } = useMessages(accountDangerMessages);
    const locale = useLocale();
    const headingId = useId();
    const count = groups.reduce((sum, group) => sum + group.recipes.length, 0);

    if (count === 0) {
        return null;
    }

    return (
        <section aria-labelledby={headingId} className="flex flex-col gap-2">
            <h4 id={headingId} className="text-label text-ink">
                {erase.deletedHeading}
            </h4>
            <p className="text-meta text-ink-muted">{pluralOf(erase.deletedCount, count, locale)}</p>
            {groups.map((group) => (
                <div key={group.reason} className="flex flex-col gap-1">
                    <p className="text-meta text-ink-muted">
                        {pluralOf(erase.deletedReason[group.reason], group.recipes.length, locale)}
                    </p>
                    <ul className="flex flex-col gap-1">
                        {group.recipes.map((recipe) => (
                            <li key={recipe.id} className="text-meta text-ink">
                                {recipe.title}
                            </li>
                        ))}
                    </ul>
                </div>
            ))}
        </section>
    );
};
