/**
 * @module @commise/features-recipes/form — `SourceLockedAnswerRow` (native): the Source row of a confirmed answer that is
 * not a web page (ADR-0100), the React Native leaf of `./SourceLockedAnswerRow.tsx`. After a downgrade the answer is
 * announced and takes screen-reader focus (SC 2.4.3).
 *
 * @pattern Adapter over `useScreenReaderFocusOnSignal` — the screen-reader focus move the host's signal asks for
 */
import { useMessages } from '@commise/i18n/react';
import { useScreenReaderFocusOnSignal } from '@commise/ui/screen-reader-focus';
import { Text } from '@commise/ui/text';
import type { ComponentRef, FC } from 'react';

import { editorMessages } from '../editor/messages.js';
import { SourceCitation } from './SourceCitation.native.js';
import { SourceColumn } from './SourceColumn.native.js';
import { SourceHelpLink } from './SourceHelpLink.native.js';

/** Props for `SourceLockedAnswerRow`. */
export interface SourceLockedAnswerRowNativeProps {
    /** The answer in words, or `undefined` when this app cannot word it: then no answer line is drawn. */
    readonly answer?: string;
    readonly citation?: string;
    readonly askHref?: string;
    /** Open the support page in the browser. */
    readonly onOpen: (url: string) => void;
    /** A counter the host advances when the answer is to take focus. */
    readonly focusSignal: number;
}

/**
 * The Source row of a locked answer.
 *
 * @componentKind render
 */
export const SourceLockedAnswerRow: FC<SourceLockedAnswerRowNativeProps> = ({
    answer,
    citation,
    askHref,
    onOpen,
    focusSignal,
}) => {
    const { source: m } = useMessages(editorMessages);
    const focusTarget = useScreenReaderFocusOnSignal<ComponentRef<typeof Text>>(focusSignal);

    return (
        <SourceColumn>
            <Text typeRole="label" color="$inkMuted">
                {m.label}
            </Text>
            {answer === undefined ? null : (
                <Text ref={focusTarget} typeRole="body" color="$ink">
                    {answer}
                </Text>
            )}
            <SourceCitation text={citation} />
            <Text typeRole="meta" color="$inkMuted">
                {m.locked}
            </Text>
            <SourceHelpLink href={askHref} text={m.askChangeNative} onOpen={onOpen} />
        </SourceColumn>
    );
};
