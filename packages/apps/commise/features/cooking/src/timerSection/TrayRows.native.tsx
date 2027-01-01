import { FadingScroller } from '@commise/ui/fading-scroller';
import type { FC } from 'react';
import { View } from 'tamagui';

import type { TrayRowsProps } from './sectionProps.js';

/**
 * The rows of the open section, which scroll.
 *
 * @componentKind render
 */
export const TrayRows: FC<TrayRowsProps> = ({ label, maxHeight, children }) => (
    <View flexShrink={1} minHeight={0} maxHeight={maxHeight}>
        <FadingScroller label={label}>{children}</FadingScroller>
    </View>
);
