import type { FC, ReactNode } from 'react';

/**
 * The card's action row, held at its foot.
 *
 * @componentKind render
 */
export const ResumeCardFooter: FC<{ readonly children: ReactNode }> = ({ children }) => (
    <div className="relative z-10 mx-[10px] mt-auto flex flex-col items-stretch pt-4">{children}</div>
);
