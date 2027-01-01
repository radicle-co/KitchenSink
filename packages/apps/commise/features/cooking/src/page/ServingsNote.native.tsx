/**
 * @module page/ServingsNote (native) — the note that the steps give amounts for the recipe's own servings.
 */
import { ScrollerText } from '@commise/ui/scroller-text';
import type { FC } from 'react';
import { YStack } from 'tamagui';

import type { ServingsNoteProps } from './pageProps.js';

/**
 * The note.
 *
 * @componentKind render
 */
export const ServingsNote: FC<ServingsNoteProps> = ({ note }) => (
    <YStack role="note" collapsable={false}>
        <ScrollerText typeRole="meta" color="$inkSoft">
            {note}
        </ScrollerText>
    </YStack>
);
