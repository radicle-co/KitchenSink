/**
 * @module DoneRowAgo.native — "Done 2 min ago", after the cook's words on the narrowest page.
 */
import { Text } from '@commise/ui/text';
import type { FC } from 'react';

import type { TimerWordsProps } from './sectionProps.js';

/**
 * "Done 2 min ago", after the words.
 *
 * @componentKind render
 */
export const DoneRowAgo: FC<{ readonly line: TimerWordsProps['words'] }> = ({ line }) => (
    <Text typeRole="meta" color="$onRinging">
        {line}
    </Text>
);
