'use client';

/**
 * @module @commise/features-recipes/editor — `PublishBlockedSheet` (web): what Publish says when the cook chose Private and
 * cannot keep it - every private slot is used, or the recipe is an imported public-web one that needs Premium and a change
 * of the cook's own (owner ruling 2026-10-26). A polite dialog with two choices of EQUAL weight, neither preselected:
 * Publish as public and Keep as draft, on `DialogActions` (stacked or in one row by the row's own width, Keep as draft
 * in the main place because it changes nothing, so the sheet never nudges into making public).
 *
 * Escape, the scrim and Close all mean Keep as draft, so dismissing can never publish (DSA Art. 25: no nudge into making
 * public what the cook asked to keep private). On the design-system `Sheet`, not `ConfirmDialog`, as
 * `PublishOpenChoicesSheet` is: that primitive is for a destructive step, and this is a non-destructive choice. The Premium
 * line is off until feature 010 exists (`SUBSCRIPTION_ENTRY_POINTS_ON`).
 *
 * Props in, markup out; the words are `publishBlockedCopyOf`'s. The native leaf is
 * `./PublishBlockedSheet.native.tsx`.
 *
 * @pattern Adapter over the design-system `Sheet` — the ask's words and the one dismiss path on the house sheet
 */
import { SUBSCRIPTION_ENTRY_POINTS_ON } from '@commise/features-account';
import { useMessages } from '@commise/i18n/react';
import { Button } from '@commise/ui/button';
import { DialogActions } from '@commise/ui/dialog-actions';
import { Sheet } from '@commise/ui/sheet';
import type { FC } from 'react';

import { editorMessages } from './messages.js';
import { publishBlockedCopyOf } from './publishBlockedCopy.js';
import type { PublishBlockedSheetProps } from './publishBlockedSheetProps.js';

/**
 * The blocked-publish dialog.
 *
 * @componentKind render
 */
export const PublishBlockedSheet: FC<PublishBlockedSheetProps> = ({
    open,
    slotTotal,
    onKeepDraft,
    onPublishPublic,
    refusal,
}) => {
    const { publishBlocked: m } = useMessages(editorMessages);
    const copy = publishBlockedCopyOf(slotTotal, m, SUBSCRIPTION_ENTRY_POINTS_ON, undefined, refusal);

    return (
        <Sheet
            open={open}
            onOpenChange={(next) => {
                if (!next) {
                    onKeepDraft();
                }
            }}
            title={copy.title}
            closeLabel={m.close}
            size="content"
            presentation="dialog"
            footer={
                <DialogActions sideBySideFrom={600} shares="equal">
                    {onPublishPublic === undefined ? null : (
                        <Button variant="secondary" icon="globe" width="fill" onPress={onPublishPublic}>
                            {m.publishPublic}
                        </Button>
                    )}
                    <Button variant="secondary" icon="pencilLine" width="fill" onPress={onKeepDraft}>
                        {m.keepDraft}
                    </Button>
                </DialogActions>
            }
        >
            <div className="flex flex-col gap-3">
                <p className="text-body text-ink">{copy.body}</p>
                {copy.upsell === undefined ? null : <p className="text-list text-ink-muted">{copy.upsell}</p>}
            </div>
        </Sheet>
    );
};
