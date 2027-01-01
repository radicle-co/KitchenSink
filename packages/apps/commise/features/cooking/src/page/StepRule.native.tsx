/**
 * @module page/StepRule (native) — the rule between two steps. Decoration only.
 */
import type { FC } from 'react';
import { YStack } from 'tamagui';

/**
 * The rule.
 *
 * @componentKind render
 */
export const StepRule: FC = () => <YStack aria-hidden height={1} backgroundColor="$lineRule" />;
