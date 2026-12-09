/**
 * @module @commise/features-recipes/form — `SourceCitation` (native): the citation under a Source answer. The web leaf is
 * `./SourceCitation.tsx`.
 */
import { Text } from '@commise/ui/text';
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
        <Text typeRole="meta" color="$inkMuted" flexShrink={1}>
            {text}
        </Text>
    );
