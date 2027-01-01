import type { FC, ReactNode } from 'react';

/**
 * Where the more-actions menu stands: over the photo's end corner.
 *
 * @componentKind render
 */
export const ResumeCardMenuSlot: FC<{ readonly children: ReactNode }> = ({ children }) => (
    <div className="absolute end-3.5 top-3.5 z-10">{children}</div>
);
