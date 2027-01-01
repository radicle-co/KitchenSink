/**
 * @module BarCountWords.native — the count at the end of a closed bar, in words.
 */
import { Text } from '@commise/ui/text';
import type { FC } from 'react';

import type { BarCountWordsProps } from './sectionProps.js';

/**
 * The count in words.
 *
 * @componentKind render
 */
export const BarCountWords: FC<BarCountWordsProps> = ({ text, ink }) => (
    <Text typeRole="label" color={ink === 'inkMuted' ? '$inkMuted' : '$onRinging'} marginStart="auto">
        {text}
    </Text>
);
