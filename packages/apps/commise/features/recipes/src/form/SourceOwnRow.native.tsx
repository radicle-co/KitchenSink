/**
 * @module @commise/features-recipes/form — `SourceOwnRow` (native): the Source row of a confirmed "I wrote this" (ADR-0100),
 * the React Native leaf of `./SourceOwnRow.tsx`. The help link opens through `onOpen`.
 */
import { useMessages } from '@commise/i18n/react';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';

import { editorMessages } from '../editor/messages.js';
import { SourceColumn } from './SourceColumn.native.js';
import { SourceHelpLink } from './SourceHelpLink.native.js';
import { SourceStartButton } from './SourceStartButton.native.js';

/** Props for `SourceOwnRow`. */
export interface SourceOwnRowNativeProps {
    readonly answer: string;
    readonly askHref?: string;
    /** Open the support page in the browser. */
    readonly onOpen: (url: string) => void;
    /** The cook asked to change the answer. */
    readonly onChangeAnswer: () => void;
}

/**
 * The Source row of a confirmed "I wrote this".
 *
 * @componentKind render
 */
export const SourceOwnRow: FC<SourceOwnRowNativeProps> = ({ answer, askHref, onOpen, onChangeAnswer }) => {
    const { source: m } = useMessages(editorMessages);

    return (
        <SourceColumn>
            <Text typeRole="label" color="$inkMuted">
                {m.label}
            </Text>
            <Text typeRole="body" color="$ink">
                {answer}
            </Text>
            <SourceStartButton label={m.changeOwn} onPress={onChangeAnswer} />
            <SourceHelpLink href={askHref} text={m.askOtherNative} onOpen={onOpen} />
        </SourceColumn>
    );
};
