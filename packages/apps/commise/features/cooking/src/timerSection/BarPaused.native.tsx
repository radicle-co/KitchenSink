/**
 * @module BarPaused.native — "paused" in the closed bar.
 */
import { Text } from '@commise/ui/text';
import type { FC } from 'react';

import type { TimerWordsProps } from './sectionProps.js';

/**
 * "paused".
 *
 * @componentKind render
 */
export const BarPaused: FC<TimerWordsProps> = ({ words }) => (
    <Text typeRole="bodyStrong" color="$inkSoft">
        {words}
    </Text>
);
