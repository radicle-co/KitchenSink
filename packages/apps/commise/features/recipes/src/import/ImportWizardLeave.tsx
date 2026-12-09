'use client';

/**
 * @module @commise/features-recipes/import — `ImportWizardLeave` (web): "Save and leave?" (board WizardLeave). Says how
 * many recipes the cook reviewed, that the rest are saved now — matched foods and the usual defaults set, every other
 * line as written — and that they wait under "To review" in My recipes, resuming at the next recipe. Then Keep reviewing
 * or Save and leave.
 *
 * ⚠️ NOT the design system's `ConfirmDialog`: that primitive is for a destructive step and paints its confirm in the
 * danger tone, and leaving loses nothing. So it is the house `Sheet` (a dialog on web, sized to its content), whose
 * every close route keeps reviewing. At narrow the two actions stack, Save and leave LAST, nearest the thumb; from the
 * `nav` width they share a row, the primary at its end. The DOM order is the visual order, so Tab and the eye agree
 * (U11).
 *
 * Render and controlled. The native leaf is `./ImportWizardLeave.native.tsx`.
 */
import { useLocale, useMessages } from '@commise/i18n/react';
import { Button } from '@commise/ui/button';
import { DialogActions } from '@commise/ui/dialog-actions';
import { Sheet } from '@commise/ui/sheet';
import type { FC } from 'react';

import { importMessages } from './messages.js';
import type { ImportWizardLeaveProps } from './props.js';
import { leaveCopyOf } from './wizardCopy.js';

/**
 * "Save and leave?"
 *
 * @componentKind render
 */
export const ImportWizardLeave: FC<ImportWizardLeaveProps> = ({
    open,
    reviewed,
    total,
    resumeAt,
    onKeepReviewing,
    onConfirm,
    saving = false,
}) => {
    const { leave: l, saveAsWritten } = useMessages(importMessages);
    const locale = useLocale();
    const copy = leaveCopyOf({ reviewed, total, resumeAt }, l, saveAsWritten, locale);

    return (
        <Sheet
            open={open}
            onOpenChange={(next) => {
                if (!next) {
                    onKeepReviewing();
                }
            }}
            title={l.title}
            closeLabel={l.close}
            size="content"
            presentation="dialog"
            footer={
                <DialogActions sideBySideFrom={600}>
                    <Button variant="secondary" icon="chevronLeft" width="fill" onPress={onKeepReviewing}>
                        {l.keep}
                    </Button>
                    <Button icon="save" width="fill" busy={saving} onPress={onConfirm}>
                        {l.confirm}
                    </Button>
                </DialogActions>
            }
        >
            <div className="flex flex-col gap-3 text-body text-ink">
                <p>{copy.reviewed}</p>
                <p>{copy.rest}</p>
                <p>{copy.rule}</p>
                <p>{copy.resume}</p>
            </div>
        </Sheet>
    );
};
