import type { FC } from 'react';
import { View } from 'react-native';

import type { PullAreaProps } from './sectionProps.js';
import { useTrayPull } from './useTrayPull.native.js';

/**
 * An area that a pull up opens.
 *
 * @componentKind orchestration
 */
export const PullArea: FC<PullAreaProps> = ({ onPull, children }) => (
    <View {...useTrayPull('up', onPull)}>{children}</View>
);
