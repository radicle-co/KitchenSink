/**
 * @module @commise/features-account/danger — `EraseDonateSection` (native): the heading and help of the choice to keep recipes public, around what the host nests.
 */
import { useMessages } from '@commise/i18n/react';
import { Text } from '@commise/ui/text';
import type { FC, ReactNode } from 'react';

import { accountDangerMessages } from './messages.js';

/**
 * The section. It returns a fragment: `DialogContent` sets the gap between its direct children.
 *
 * @componentKind render
 */
export const EraseDonateSection: FC<{ readonly children: ReactNode }> = ({ children }) => {
    const { erase } = useMessages(accountDangerMessages);

    return (
        <>
            <Text role="heading" typeRole="cardTitle" marginTop="$1">
                {erase.donateHeading}
            </Text>
            <Text typeRole="meta" color="$inkMuted">
                {erase.donateHelp}
            </Text>
            {children}
        </>
    );
};
