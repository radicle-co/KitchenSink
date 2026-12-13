'use client';

/**
 * @module @commise/features-recipes/actions — `SourceStatementSheet` (web): "Where is this recipe from?", asked before a
 * pasted recipe goes public (ADR-0095). A centred dialog (a bottom sheet on a narrow screen) on the design-system `Sheet`,
 * with the answers as a `RadioList`, the one field the chosen answer reveals, and a pinned footer saying what the answer does
 * before the cook confirms.
 *
 * Close, Escape and the scrim all mean the dismiss (Keep as draft, or Cancel): nothing is sent. While the change is in flight
 * (the recipe page) none of them does, and the list and the dismiss are disabled. The confirm is drawn as unavailable, and
 * stays focusable, until an answer is chosen.
 *
 * What it draws is `view`'s, built by the host with `useStatementSheetView` and shared with the native leaf
 * (`./SourceStatementSheet.native.tsx`); the state is `useStatementSheet`'s.
 *
 * @pattern Adapter over the design-system `Sheet` — the ask's words and its one dismiss path on the house sheet
 */
import { useMessages } from '@commise/i18n/react';
import { Button } from '@commise/ui/button';
import { DialogActions } from '@commise/ui/dialog-actions';
import { RadioList } from '@commise/ui/radio-list';
import { Sheet } from '@commise/ui/sheet';
import { useId, type FC } from 'react';

import { recipeActionMessages } from './messages.js';
import { StatementAnswerField } from './StatementAnswerField.js';
import type { SourceStatementSheetProps } from './sourceStatementSheetProps.js';

/**
 * The source-statement dialog.
 *
 * @componentKind orchestration
 */
export const SourceStatementSheet: FC<SourceStatementSheetProps> = ({
    open,
    view,
    dispatch,
    onConfirm,
    onDismiss,
    onDismissed,
}) => {
    const { sourceStatement: m } = useMessages(recipeActionMessages);
    const ids = useId();
    const bodyId = `${ids}-body`;
    const effectId = `${ids}-effect`;
    const { field } = view;

    return (
        <Sheet
            open={open}
            // Every close route lands here with `false`; none dismisses while the change is in flight.
            onOpenChange={(next) => {
                if (!next && !view.busy) {
                    onDismiss();
                }
            }}
            title={m.title}
            describedBy={view.body === undefined ? [effectId] : [bodyId, effectId]}
            closeLabel={m.close}
            size="content"
            presentation="dialog"
            busy={view.busy}
            {...(onDismissed === undefined ? {} : { onDismissed })}
            footer={
                <div className="flex flex-col gap-3">
                    <p id={effectId} className="text-meta text-ink-muted">
                        {m.effect}
                    </p>
                    <DialogActions sideBySideFrom={400} shares="equal">
                        <Button variant="secondary" width="fill" disabled={view.busy} onPress={onDismiss}>
                            {view.dismissLabel}
                        </Button>
                        <Button
                            variant="primary"
                            icon="check"
                            width="fill"
                            busy={view.busy}
                            refused={view.confirmRefused}
                            onPress={onConfirm}
                        >
                            {view.confirmLabel}
                        </Button>
                    </DialogActions>
                </div>
            }
        >
            <div className="flex flex-col gap-4">
                {view.body === undefined ? null : (
                    <p id={bodyId} className="text-body text-ink">
                        {view.body}
                    </p>
                )}
                <RadioList
                    label={m.title}
                    options={view.options}
                    value={view.value}
                    disabled={view.busy}
                    onChange={(answer) => dispatch({ type: 'choose', answer })}
                />
                {field === undefined ? null : (
                    <StatementAnswerField field={field} busy={view.busy} dispatch={dispatch} onConfirm={onConfirm} />
                )}
                {view.errorText === undefined ? null : (
                    <p role="alert" className="text-body text-danger-text">
                        {view.errorText}
                    </p>
                )}
            </div>
        </Sheet>
    );
};
