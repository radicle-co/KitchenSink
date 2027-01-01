/**
 * @module @commise/features-account/danger — `EraseNoneKeepable` (native): the line that stands where the recipes
 * would, when none of the private ones can be kept.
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
export const EraseNoneKeepable: FC = () => {
    const { erase } = useMessages(accountDangerMessages);

    return (
        <Text typeRole="meta" color="$inkMuted">
            {erase.donateNoneKeepable}
        </Text>
    );
};
