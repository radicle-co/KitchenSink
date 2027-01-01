/**
 * @module home/ResumeCardName — the card's name and step.
 *
 * @pattern Compound Component — one part of the Home card, nested by its orchestrator
 */
import { PressScale } from '@commise/ui/press-scale';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';

import { Name, Block } from './resumeCardStyles.native.js';
import type { ResumeNavigation } from './resumeCardProps.js';

/**
 * The card's name and step; the name goes to the recipe.
 *
 * @componentKind orchestration
 */
export const ResumeCardName: FC<ResumeNavigation & { readonly name: string; readonly step: string }> = ({
    name,
    step,
    onPress,
}) => (
    <Block>
        <PressScale accessibilityRole="link" accessibilityLabel={name} onPress={onPress}>
            <Name typeRole="sectionTitle">{name}</Name>
        </PressScale>
        <Text typeRole="meta" color="$inkMuted">
            {step}
        </Text>
    </Block>
);
