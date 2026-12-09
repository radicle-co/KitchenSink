/**
 * @module @commise/features-recipes/form — `SourceAnsweredRow` (native): the Source row of an answer stored and not
 * confirmed yet (ADR-0100), the React Native leaf of `./SourceAnsweredRow.tsx`.
 */
import { useMessages } from '@commise/i18n/react';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';

import { editorMessages } from '../editor/messages.js';
import { SourceCitation } from './SourceCitation.native.js';
import { SourceColumn } from './SourceColumn.native.js';
import { SourceStartButton } from './SourceStartButton.native.js';

/** Props for `SourceAnsweredRow`. */
export interface SourceAnsweredRowProps {
    readonly answer: string;
    readonly citation?: string;
    /** The cook asked to change the answer. */
    readonly onChangeAnswer: () => void;
}

/**
 * The Source row of an answer not confirmed yet.
 *
 * @componentKind render
 */
export const SourceAnsweredRow: FC<SourceAnsweredRowProps> = ({ answer, citation, onChangeAnswer }) => {
    const { source: m } = useMessages(editorMessages);

    return (
        <SourceColumn>
            <Text typeRole="label" color="$inkMuted">
                {m.label}
            </Text>
            <Text typeRole="body" color="$ink">
                {answer}
            </Text>
            <SourceCitation text={citation} />
            <Text typeRole="meta" color="$inkMuted">
                {m.lockWarning}
            </Text>
            <SourceStartButton label={m.changeAnswer} onPress={onChangeAnswer} />
        </SourceColumn>
    );
};
