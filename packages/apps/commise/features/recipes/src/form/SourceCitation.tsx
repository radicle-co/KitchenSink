/**
 * @module @commise/features-recipes/form — `SourceCitation` (web): the citation under a Source answer. The native leaf is
 * `./SourceCitation.native.tsx`.
 */
import type { FC } from 'react';

/** Props for `SourceCitation`. */
export interface SourceCitationProps {
    /** The citation, or `undefined` or empty when there is none: then nothing is drawn. */
    readonly text?: string;
}

/**
 * A citation, when there is one.
 *
 * @componentKind render
 */
export const SourceCitation: FC<SourceCitationProps> = ({ text }) =>
    text === undefined || text === '' ? null : (
        <span className="min-w-0 break-words text-caption text-ink-muted">{text}</span>
    );
