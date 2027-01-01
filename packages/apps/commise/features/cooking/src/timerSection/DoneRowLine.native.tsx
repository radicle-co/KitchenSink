import type { FC } from 'react';
import { View } from 'tamagui';

/**
 * The line between two done rows.
 *
 * @componentKind render
 */
export const DoneRowLine: FC = () => <View aria-hidden height={1} backgroundColor="$onRinging" opacity={0.22} />;
