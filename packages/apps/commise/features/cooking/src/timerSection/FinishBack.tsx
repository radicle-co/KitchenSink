import type { FC, ReactNode } from 'react';

/**
 * A browser has no hardware Back: the question's own button closes it.
 *
 * @pattern Null Object — the platform with no hardware Back takes none
 *
 * @componentKind orchestration
 */
export const FinishBack: FC<{ readonly onBack: () => void; readonly children: ReactNode }> = ({ children }) => (
    <>{children}</>
);
