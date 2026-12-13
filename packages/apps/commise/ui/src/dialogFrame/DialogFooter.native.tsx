/**
 * @module @commise/ui/dialog-frame — the dialog card's pinned footer (stub, red step).
 *
 * @componentKind render
 */
import type { FC, ReactNode } from 'react';
import { YStack } from 'tamagui';

/** The footer of a dialog card. */
export const DialogFooter: FC<{ readonly children: ReactNode }> = ({ children }) => <YStack>{children}</YStack>;
