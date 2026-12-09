/**
 * @module @commise/features-recipes/form — `SourceColumn` (native): the column every Source row stacks its lines in.
 * Styled with Tamagui only (ADR-0080).
 */
import { styled, YStack } from 'tamagui';

/** The column of a Source row. */
export const SourceColumn = styled(YStack, { name: 'SourceField', gap: '$1' });
