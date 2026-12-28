/**
 * @module @commise/features-account/danger — `EraseRecipesFailed` (native): the line that stands where the recipes
 * would, when their list could not load.
 */
import { useMessages } from '@commise/i18n/react';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';

import { accountDangerMessages } from './messages.js';

/**
 * The line.
 *
 * @componentKind render
 */
export const EraseRecipesFailed: FC = () => {
    const { erase } = useMessages(accountDangerMessages);

    return (
        <Text typeRole="meta" color="$inkMuted">
            {erase.recipesError}
        </Text>
    );
};
