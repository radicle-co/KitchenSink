import { Text } from '@commise/ui/text';
import type { FC } from 'react';

import { Name, Block } from './resumeCardStyles.js';

/**
 * The name and reason of a card whose recipe is gone.
 *
 * @componentKind render
 */
export const ResumeCardGone: FC<{ readonly name: string; readonly line: string }> = ({ name, line }) => (
    <Block>
        <Name typeRole="sectionTitle" role="heading">
            {name}
        </Name>
        <Text typeRole="meta" color="$inkMuted">
            {line}
        </Text>
    </Block>
);
