import type { FC } from 'react';
import { YStack } from 'tamagui';

import type { GrabBarProps } from './sectionProps.js';

const FILL = { lineControl: '$lineControl', onRinging: '$onRinging' } as const;

/**
 * The 36 by 4 bar that says the section can be pulled.
 *
 * @componentKind render
 */
export const GrabBar: FC<GrabBarProps> = ({ fill }) => (
    <YStack aria-hidden alignSelf="center" width={36} height={4} borderRadius={2} backgroundColor={FILL[fill]} />
);
