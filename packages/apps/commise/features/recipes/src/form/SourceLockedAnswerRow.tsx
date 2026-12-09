/**
 * @module @commise/features-recipes/form — `SourceLockedAnswerRow` (web): the Source row of a confirmed answer that is not a
 * web page (ADR-0100): the answer when this app can word it, its citation, the reason and a link to ask us. After a downgrade
 * the answer takes focus (SC 2.4.3). The native leaf is `./SourceLockedAnswerRow.native.tsx`.
 *
 * @pattern Adapter over `useFocusOnSignal` — the DOM focus move the host's signal asks for
 */
import { useMessages } from '@commise/i18n/react';
import { useFocusOnSignal } from '@commise/ui/dialog-focus';
import type { FC } from 'react';

import { editorMessages } from '../editor/messages.js';
import { SourceCitation } from './SourceCitation.js';
import { SourceHelpLink } from './SourceHelpLink.js';

/** Props for `SourceLockedAnswerRow`. */
export interface SourceLockedAnswerRowProps {
    /** The answer in words, or `undefined` when this app cannot word it: then no answer line is drawn. */
    readonly answer?: string;
    readonly citation?: string;
    readonly askHref?: string;
    /** A counter the host advances when the answer is to take focus. */
    readonly focusSignal: number;
}

/**
 * The Source row of a locked answer.
 *
 * @componentKind render
 */
export const SourceLockedAnswerRow: FC<SourceLockedAnswerRowProps> = ({ answer, citation, askHref, focusSignal }) => {
    const { source: m } = useMessages(editorMessages);
    const focusTarget = useFocusOnSignal<HTMLSpanElement>(focusSignal);

    return (
        <div className="flex flex-col gap-1">
            <span className="text-label text-ink-muted">{m.label}</span>
            {answer === undefined ? null : (
                <span ref={focusTarget} tabIndex={-1} className="text-body-sm font-medium text-ink outline-none">
                    {answer}
                </span>
            )}
            <SourceCitation text={citation} />
            <p className="text-caption text-ink-muted">{m.locked}</p>
            <SourceHelpLink href={askHref} text={m.askChangeWeb} />
        </div>
    );
};
