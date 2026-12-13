/**
 * @module @commise/ui/dialog-frame — the dialog card's scrolling body (stub, red step).
 *
 * @componentKind render
 */
import type { FC, ReactNode } from 'react';
import { YStack } from 'tamagui';

/** The body of a dialog card. */
export const DialogBody: FC<{ readonly children: ReactNode }> = ({ children }) => <YStack>{children}</YStack>;
