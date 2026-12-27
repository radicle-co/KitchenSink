/**
 * @module @commise/ui/dialog-frame — the dialog card, with the measures of its footer rule: the card's, the content's
 * and the footer's heights, the decision (`dialogFooterScrolls`), and the memento that keeps the footer's height the
 * same in both places. It is its own part because the frame stays mounted while closed: these measures belong to one
 * opening, so a card that shows again starts with none, and the footer is pinned until the new layout reports.
 *
 * @pattern Context Object — the title, the measures and the decision, provided to the parts the host composes
 * @pattern Adapter over React Native's `onLayout` — three layout reports become the inputs of the `dialogFooterScrolls`
 *     Specification
 */
import { useState, type FC, type ReactNode } from 'react';
import type { TamaguiTextElement } from 'tamagui';

import { useDialogActionsWidthMemento } from '../dialogActions/dialogActionsWidth.js';
import { DialogEngine } from './DialogEngine.native.js';
import { dialogFooterScrolls, type DialogFooterMeasure } from './dialogFooterRule.js';
import { DialogFrameProvider, type LayoutReport } from './dialogFrameContext.native.js';

/** Props for {@link DialogCard}. */
export interface DialogCardProps {
    readonly title: string;
    readonly titleRef: React.Ref<TamaguiTextElement>;
    readonly role: 'alert' | 'dialog';
    readonly onEngineClose: () => void;
    readonly children: ReactNode;
}

const UNMEASURED: DialogFooterMeasure = { card: 0, content: 0, footer: 0 };

/**
 * The card and the context its parts read. It holds the three heights and records one per `onLayout`; an unchanged
 * height keeps the same state object, so a repeated layout pass does not render again.
 *
 * @componentKind orchestration
 */
export const DialogCard: FC<DialogCardProps> = ({ title, titleRef, role, onEngineClose, children }) => {
    const [measure, setMeasure] = useState(UNMEASURED);
    const actionsWidth = useDialogActionsWidthMemento();

    const record =
        (part: keyof DialogFooterMeasure) =>
        (event: LayoutReport): void => {
            const { height } = event.nativeEvent.layout;

            setMeasure((current) => (current[part] === height ? current : { ...current, [part]: height }));
        };

    return (
        <DialogFrameProvider
            value={{
                title,
                titleRef,
                footerScrolls: dialogFooterScrolls(measure),
                measure,
                onContentLayout: record('content'),
                onFooterLayout: record('footer'),
                actionsWidth,
            }}
        >
            <DialogEngine role={role} onEngineClose={onEngineClose} onLayout={record('card')}>
                {children}
            </DialogEngine>
        </DialogFrameProvider>
    );
};
