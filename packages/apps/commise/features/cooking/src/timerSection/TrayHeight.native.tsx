import type { FC } from 'react';
import { View } from 'tamagui';

import type { TrayHeightProps } from './sectionProps.js';

/**
 * The height of the open section's rows.
 *
 * @componentKind render
 */
export const TrayHeight: FC<TrayHeightProps> = ({ maxHeight, children }) => (
    <View flexShrink={1} minHeight={0} maxHeight={maxHeight}>
        {children}
    </View>
);
