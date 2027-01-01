/**
 * @module DoneRowWords.native — the row of the cook's words under a done row's name and buttons.
 */
import type { FC } from 'react';
import { YStack } from 'tamagui';

import type { DoneRowWordsProps } from './sectionProps.js';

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
