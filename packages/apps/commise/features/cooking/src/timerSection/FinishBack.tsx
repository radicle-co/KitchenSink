import type { FC, ReactNode } from 'react';

/**
 * A browser has no hardware Back: the question's own button closes it.
 *
 * @componentKind render
 */
export const FinishBack: FC<{ readonly onBack: () => void; readonly children: ReactNode }> = ({ children }) => (
    <>{children}</>
);
