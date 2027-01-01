/**
 * @module home/ResumeCardGone — the name and reason of a gone recipe.
 *
 * @pattern Compound Component — one part of the Home card, nested by its orchestrator
 */
import { Text } from '@commise/ui/text';
import type { FC } from 'react';

import { Name, Block } from './resumeCardStyles.native.js';

/**
 * The name and reason of a card whose recipe is gone.
 *
 * @componentKind orchestration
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
