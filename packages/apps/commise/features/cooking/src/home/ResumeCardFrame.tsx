import type { FC, ReactNode } from 'react';

/**
 * The card is a CSS container, so its buttons choose their words from the card's width.
 *
 * @componentKind render
 */
export const ResumeCardFrame: FC<{ readonly children: ReactNode }> = ({ children }) => (
    <article className="relative flex h-full w-full flex-col rounded-lg bg-paper p-[6px] pb-4 shadow-md ring-1 ring-inset ring-line-divider [container-type:inline-size]">
        {children}
    </article>
);
