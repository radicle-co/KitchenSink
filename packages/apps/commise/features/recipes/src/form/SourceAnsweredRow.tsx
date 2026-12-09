/**
 * @module @commise/features-recipes/form — `SourceAnsweredRow` (web): the Source row of an answer that is stored and not
 * confirmed yet (ADR-0100): the answer, its citation, the warning that publishing locks it, and the control that changes
 * it. The native leaf is `./SourceAnsweredRow.native.tsx`.
 */
import { useMessages } from '@commise/i18n/react';
import { Button } from '@commise/ui/button';
import type { FC } from 'react';

import { editorMessages } from '../editor/messages.js';
import { SourceCitation } from './SourceCitation.js';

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
        <div className="flex flex-col gap-1">
            <span className="text-label text-ink-muted">{m.label}</span>
            <span className="text-body-sm font-medium text-ink">{answer}</span>
            <SourceCitation text={citation} />
            <p className="text-caption text-ink-muted">{m.lockWarning}</p>
            <div>
                <Button variant="ghost" onPress={onChangeAnswer}>
                    {m.changeAnswer}
                </Button>
            </div>
        </div>
    );
};
