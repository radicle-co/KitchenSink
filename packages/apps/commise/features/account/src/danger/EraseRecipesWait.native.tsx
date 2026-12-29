/**
 * @module @commise/features-account/danger — `EraseRecipesWait` (native): the recipe list is still being read. The
 * region says it once; the count and the bar are outside it, or a long read would be spoken page by page.
 */
import { fillTemplate } from '@commise/i18n';
import { useMessages } from '@commise/i18n/react';
import { LiveRegion } from '@commise/ui/live-region';
import { ProgressBar } from '@commise/ui/progress-bar';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { YStack } from 'tamagui';

import { accountDangerMessages } from './messages.js';
import type { RecipesWaitProps } from './model.js';

/**
 * The wait, with how far it is once the first page says how many there are.
 *
 * @componentKind render
 */
export const EraseRecipesWait: FC<RecipesWaitProps> = ({ loaded, total }) => {
    const { erase } = useMessages(accountDangerMessages);

    return (
        <YStack gap="$1">
            <LiveRegion politeness="polite" typeRole="meta" tone="inkMuted" announceOnMount>
                {erase.recipesLoadingLabel}
            </LiveRegion>
            {total === undefined ? null : (
                <>
                    <Text typeRole="meta" color="$inkMuted">
                        {fillTemplate(erase.recipesLoadedCount, { loaded, total })}
                    </Text>
                    <ProgressBar label={erase.recipesLoadingLabel} value={loaded} max={total} />
                </>
            )}
        </YStack>
    );
};
