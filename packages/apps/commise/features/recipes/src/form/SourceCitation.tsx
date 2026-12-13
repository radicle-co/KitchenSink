/**
 * @module @commise/features-recipes/form — `SourceCitation` (web): the citation under a Source answer. The native leaf is
 * `./SourceCitation.native.tsx`.
 */
import type { FC } from 'react';
import type { SourceCitationProps } from './sourceRowProps.js';

/**
 * A citation, when there is one.
 *
 * @componentKind render
 */
export const SourceCitation: FC<SourceCitationProps> = ({ text }) =>
    text === undefined ? null : <span className="min-w-0 break-words text-caption text-ink-muted">{text}</span>;
