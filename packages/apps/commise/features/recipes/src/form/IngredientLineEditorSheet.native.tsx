/**
 * @module @commise/features-recipes/form — `IngredientLineEditorSheet` (native): the row editor's phone frame (build
 * spec §7.5.2, §7.12): a content-height bottom sheet that lifts the fields above the keyboard, with Done (primary,
 * `check`) at its foot, beside Cancel (secondary) in `DialogActions`. The React Native leaf of
 * `./IngredientLineEditorSheet.tsx`; only Cancel discards the edits, every other close route (Done, Close, Android
 * back, a swipe) is Done and keeps them, and the leaf returns the screen-reader cursor to the row once the sheet has gone.
 *
 * It frames `IngredientLineEditor` over the open row's view.
 *
 * @pattern Decorator — the sheet frame around the row editor's one field layout
 */
import { Button } from '@commise/ui/button';
import { DialogActions } from '@commise/ui/dialog-actions';
import { Sheet } from '@commise/ui/sheet';
import type { FC } from 'react';
import { YStack } from 'tamagui';

import { IngredientLineEditor } from './IngredientLineEditor.native.js';
import type { IngredientLineEditorSheetProps } from './IngredientLineEditorSheet.js';

/**
 * The row editor, as a phone sheet.
 *
 * @componentKind render
 */
export const IngredientLineEditorSheet: FC<IngredientLineEditorSheetProps> = ({ open, row, m, details }) => (
    <Sheet
        open={open && row !== undefined}
        onOpenChange={(next) => {
            if (!next) {
                row?.lineEditor.onDone();
            }
        }}
        title={row?.lineEditor.title ?? ''}
        closeLabel={row?.lineEditor.closeLabel ?? ''}
        size="content"
        // The jump to a line under review raises the notice's own focus request, which is then the only cursor move. Any
        // other opening lands on the title.
        screenReaderLanding={row?.lineEditor.noticeFocus?.requested === true ? 'content' : 'title'}
        footer={
            // The device proof finds the footer by this id, never by the text "Done": the iOS keyboard's return key can
            // read "Done".
            <YStack testID="ingredientSheetFooter">
                <DialogActions sideBySideFrom={400}>
                    <Button variant="secondary" width="fill" onPress={() => row?.lineEditor.onCancel()}>
                        {m.rowCancel}
                    </Button>
                    <Button icon="check" width="fill" onPress={() => row?.lineEditor.onDone()}>
                        {m.rowDone}
                    </Button>
                </DialogActions>
            </YStack>
        }
    >
        {row === undefined ? null : (
            <IngredientLineEditor view={row.lineEditor} index={row.index} m={m} details={details} />
        )}
    </Sheet>
);
