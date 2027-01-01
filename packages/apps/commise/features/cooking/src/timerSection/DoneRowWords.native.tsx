/**
 * @module DoneRowWords.native — what stands under a done row's name and buttons: the cook's words, and on the narrowest
 * page the "Done … ago" line after them.
 */
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { YStack } from 'tamagui';

import type { DoneRowWordsProps, TimerWordsProps } from './sectionProps.js';

/**
 * The words' own row, starting where `doneWordsInsetOf` says.
 *
 * @componentKind render
 */
export const DoneRowWords: FC<DoneRowWordsProps> = ({ inset, children }) => (
    <YStack testID="done-row-words" flexBasis="100%" gap={4} paddingStart={inset}>
        {children}
    </YStack>
);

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
