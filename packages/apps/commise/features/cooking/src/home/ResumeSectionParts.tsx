/**
 * @module home/ResumeSectionParts — the web frame of Home's section of open dishes, and its offline note.
 *
 * @pattern Compound Component — the strip nests in the frame as a plain child
 */
import type { FC, ReactNode } from 'react';

/** @componentKind render */
export const ResumeSectionFrame: FC<{ readonly title: string; readonly children: ReactNode }> = ({
    title,
    children,
}) => (
    <section aria-label={title} className="flex flex-col gap-4">
        <h2 className="text-section-title text-ink">{title}</h2>
        {children}
    </section>
);

/** @componentKind render */
export const ResumeOfflineNote: FC<{ readonly message: string }> = ({ message }) => (
    <p role="status" className="rounded-[0.875rem] bg-surface-muted px-4 py-3 text-body-sm text-ink">
        {message}
    </p>
);
