/**
 * @module home/ResumeCardPendingName — the name's place while the recipe is read.
 *
 * @pattern Compound Component — one part of the Home card, nested by its orchestrator
 */
import { PressScale } from '@commise/ui/press-scale';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';

import { Block, Bone } from './resumeCardStyles.native.js';
import type { ResumeNavigation } from './resumeCardProps.js';

/**
 * The name's place while the recipe is read.
 *
 * @componentKind orchestration
 */
export const ResumeCardPendingName: FC<ResumeNavigation & { readonly label: string; readonly step: string }> = ({
    label,
    step,
    onPress,
}) => (
    <Block>
        <PressScale accessibilityRole="link" accessibilityLabel={label} width="fill" onPress={onPress}>
            <Bone />
        </PressScale>
        <Text typeRole="meta" color="$inkMuted">
            {step}
        </Text>
    </Block>
);
