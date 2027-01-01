/**
 * @module home/ResumeTimerWords — the words of a card's timer.
 *
 * @pattern Compound Component — one part of the Home card, nested by its orchestrator
 */
import { Text } from '@commise/ui/text';
import type { FC } from 'react';

import type { ResumeTimerPlace } from './resumeTimerView.js';
import { Name } from './resumeCardStyles.native.js';

/**
 * A timer's name with its note.
 *
 * @componentKind orchestration
 */
export const ResumeTimerWords: FC<{ readonly words: ResumeTimerPlace }> = ({ words }) => (
    <Name typeRole="sectionTitle" flexGrow={1} flexShrink={1}>
        {words.name}
        {words.note === undefined ? null : (
            <Text typeRole="body" color="$inkMuted">
                {` ${words.note}`}
            </Text>
        )}
    </Name>
);
