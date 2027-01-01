import { Text } from '@commise/ui/text';
import type { FC } from 'react';

import type { TimerWordsProps } from './sectionProps.js';

/**
 * The one hint a cook ever gets about the section.
 *
 * @componentKind render
 */
export const FirstTimerHint: FC<TimerWordsProps> = ({ words }) => (
    <Text typeRole="meta" color="$inkMuted">
        {words}
    </Text>
);
