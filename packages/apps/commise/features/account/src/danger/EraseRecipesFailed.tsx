/**
 * @module @commise/features-account/danger — `EraseRecipesFailed` (web): the line that stands where the recipes
 * would, when their list could not load.
 */
import { useMessages } from '@commise/i18n/react';
import type { FC } from 'react';

import { accountDangerMessages } from './messages.js';

/**
 * The line.
 *
 * @componentKind render
 */
export const EraseRecipesFailed: FC = () => {
    const { erase } = useMessages(accountDangerMessages);

    return <p className="text-meta text-ink-muted">{erase.recipesError}</p>;
};
