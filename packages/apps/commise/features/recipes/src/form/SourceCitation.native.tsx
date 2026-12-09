/**
 * @module @commise/features-recipes/form — `SourceCitation` (native): the citation under a Source answer. The web leaf is
 * `./SourceCitation.tsx`.
 */
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import type { SourceCitationProps } from './sourceRowProps.js';

/**
 * A citation, when there is one.
 *
 * @componentKind render
 */
export const SourceCitation: FC<SourceCitationProps> = ({ text }) =>
    text === undefined ? null : (
        <Text typeRole="meta" color="$inkMuted" flexShrink={1}>
            {text}
        </Text>
    );
