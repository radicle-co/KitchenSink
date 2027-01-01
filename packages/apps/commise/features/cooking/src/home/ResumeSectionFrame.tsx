import type { FC, ReactNode } from 'react';

/**
 * @componentKind render
 */
export const ResumeSectionFrame: FC<{ readonly title: string; readonly children: ReactNode }> = ({
    title,
    children,
}) => (
    <section aria-label={title} className="flex flex-col gap-4">
        <h2 className="text-section-title text-ink">{title}</h2>
        {children}
    </section>
);
