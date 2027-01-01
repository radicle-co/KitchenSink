import type { FC, ReactNode } from 'react';

/**
 * The photo's rounded box.
 *
 * @componentKind render
 */
export const ResumeCardPhoto: FC<{ readonly children: ReactNode }> = ({ children }) => (
    <div className="overflow-hidden rounded-md">{children}</div>
);
