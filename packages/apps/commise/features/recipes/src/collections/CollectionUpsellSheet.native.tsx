/**
 * @module @commise/features-recipes/collections — the native Premium sheet for "Make private", the twin of the web leaf
 * (`docs/design/uiOverhaul/buildSpec.md` §5.2): the plain fact, then **See Premium** and **Not now**, both secondary `md`
 * buttons of equal size side by side, nothing pre-selected (DSA Art. 25). The host closes the sheet on See Premium: the
 * subscription surface is not built yet (010).
 *
 * It sends nothing; the host decides what follows.
 *
 * @pattern Adapter over the design-system `Sheet`
 */
import { SUBSCRIPTION_ENTRY_POINTS_ON } from '@commise/features-account';
import { useMessages } from '@commise/i18n/react';
import { Button } from '@commise/ui/button';
import { DialogActions } from '@commise/ui/dialog-actions';
import { nativeTokens } from '@commise/ui/native';
import { Sheet } from '@commise/ui/sheet';
import { useTheme } from '@commise/ui/theme';
import type { FC } from 'react';
import { StyleSheet, Text } from 'react-native';

import type { CollectionUpsellSheetProps } from './detailModel.js';
import { collectionMessages } from './messages.js';

/**
 * @componentKind render
 */
export const CollectionUpsellSheet: FC<CollectionUpsellSheetProps> = ({ open, onOpenChange, onSeePremium }) => {
    const { dialogs } = useMessages(collectionMessages);
    const { colors } = useTheme();

    return (
        <Sheet
            open={open}
            onOpenChange={onOpenChange}
            title={dialogs.upsellTitle}
            closeLabel={dialogs.upsellClose}
            size="content"
            footer={
                <DialogActions sideBySideFrom={400} shares="equal">
                    {SUBSCRIPTION_ENTRY_POINTS_ON ? (
                        <Button variant="secondary" icon="star" width="fill" onPress={onSeePremium}>
                            {dialogs.upsellSee}
                        </Button>
                    ) : null}
                    <Button
                        variant="secondary"
                        icon="x"
                        width="fill"
                        onPress={() => {
                            onOpenChange(false);
                        }}
                    >
                        {dialogs.upsellNotNow}
                    </Button>
                </DialogActions>
            }
        >
            <Text style={[styles.body, { color: colors.inkMuted }]}>{dialogs.upsellBody}</Text>
        </Sheet>
    );
};

const styles = StyleSheet.create({
    body: { ...nativeTokens.type.body },
});
