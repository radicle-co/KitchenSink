/**
 * @module @commise/features-recipes/form — `SourceOwnRow` (web): the Source row of a confirmed "I wrote this" (ADR-0100).
 * The answer and one button to change it; the downgrade is open, so no locked line. The native leaf is
 * `./SourceOwnRow.native.tsx`.
 */
import { useMessages } from '@commise/i18n/react';
import { Button } from '@commise/ui/button';
import type { FC } from 'react';

import { editorMessages } from '../editor/messages.js';
import { SourceHelpLink } from './SourceHelpLink.js';

/** Props for `SourceOwnRow`. */
export interface SourceOwnRowProps {
    readonly answer: string;
    readonly askHref?: string;
    /** The cook asked to change the answer. */
    readonly onChangeAnswer: () => void;
}

/**
 * The Source row of a confirmed "I wrote this".
 *
 * @componentKind render
 */
export const SourceOwnRow: FC<SourceOwnRowProps> = ({ answer, askHref, onChangeAnswer }) => {
    const { source: m } = useMessages(editorMessages);

    return (
        <div className="flex flex-col gap-1">
            <span className="text-label text-ink-muted">{m.label}</span>
            <span className="text-body-sm font-medium text-ink">{answer}</span>
            <div>
                <Button variant="ghost" onPress={onChangeAnswer}>
                    {m.changeOwn}
                </Button>
            </div>
            <SourceHelpLink href={askHref} text={m.askOtherWeb} />
        </div>
    );
};
