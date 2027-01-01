import type { FC } from 'react';

/**
 * @componentKind render
 */
export const ResumeOfflineNote: FC<{ readonly message: string }> = ({ message }) => (
    <p className="rounded-md bg-surface-muted px-4 py-3 text-body-sm text-ink">{message}</p>
);
