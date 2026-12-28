/**
 * @module @commise/features-account/danger/AccountEraseDialog.native — the NATIVE account-erasure dialog
 * (CR-002 / U4b). The React Native leaf of `AccountEraseDialog` — the
 * SAME controlled, render contract, phrase gate, and donate election as the web leaf, so the two
 * platforms can never drift on behaviour or on which inputs enable the destructive confirm.
 *
 * Renders nothing while `open` is false: the frame returns early rather than toggling `Modal`'s `visible`, because
 * under `react-native-web` a `Modal` keeps its portal content mounted across a `visible` toggle.
 *
 * The window, the scrim, the safe area, the keyboard and the card are the design system's `DialogFrame`
 * (`docs/design/compactHeightLayout.md` §9): sideways, the keyboard used to cover the phrase field and both actions,
 * with nothing to move them. Taps persist through the keyboard, so the first tap on Erase presses it.
 *
 * @pattern Adapter over `@commise/ui/dialog-frame`.
 * @pattern State — the `election` union draws one slot of the same dialog, with the same actions in every state.
 */
import { useMessages } from '@commise/i18n/react';
import { Button } from '@commise/ui/button';
import { CheckBoxGlyph } from '@commise/ui/check-box-glyph';
import { DialogActions } from '@commise/ui/dialog-actions';
import { DialogFrame } from '@commise/ui/dialog-frame';
import { Icon } from '@commise/ui/icon';
import { nativeTokens } from '@commise/ui/native';
import { Text as DesignText } from '@commise/ui/text';
import { TextInput } from '@commise/ui/text-input';
import { useTheme } from '@commise/ui/theme';
import type { FC } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ACCOUNT_ERASURE_CONFIRMATION_PHRASE } from '../erasure.js';
import { EraseConfirmWait } from './EraseConfirmWait.native.js';
import { EraseDeletedRecipes } from './EraseDeletedRecipes.native.js';
import { EraseRecipesWait } from './EraseRecipesWait.native.js';
import { accountDangerMessages } from './messages.js';
import type { AccountEraseDialogProps } from './model.js';

/** The hardware-back handler while submitting: the dialog stays open. */
const ignoreDismissal = (): void => undefined;

/**
 * @componentKind render
 */
export const AccountEraseDialog: FC<AccountEraseDialogProps> = ({
    open,
    election,
    canConfirm,
    waitsForRecipes,
    waitEnded,
    selectedRecipeIds,
    onToggleRecipe,
    phrase,
    onPhraseChange,
    submitting = false,
    submitError = false,
    onConfirm,
    onCancel,
}) => {
    const { erase } = useMessages(accountDangerMessages);
    const selected = new Set(selectedRecipeIds);
    // Colour from the theme at render (D15), as the web twin's role utilities.
    const { colors } = useTheme();
    const body = [styles.body, { color: colors.inkMuted }];
    const ink = { color: colors.ink };
    const danger = { color: colors.dangerText };

    return (
        // ⛔ No dismissal while `submitting`, as on web: the caller's erasure is still in flight, and dismissing
        // unmounts the caller that finishes it.
        <DialogFrame
            open={open}
            onRequestClose={submitting ? ignoreDismissal : onCancel}
            title={erase.title}
            role="dialog"
        >
            {/* As the Close dialog's body: `inkMuted`, with the danger colour on a glyph and not on the whole sentence, so
                colour is not the only cue (W-24; `buildSpec.md` §10). */}
            <View style={styles.warningRow}>
                <Icon name="triangleAlert" size={20} tone="dangerText" />
                <Text style={[styles.warning, { color: colors.inkMuted }]}>{erase.warning}</Text>
            </View>
            <Text style={body}>{erase.distinction}</Text>

            <Text accessibilityRole="header" style={[styles.sectionHeading, ink]}>
                {erase.donateHeading}
            </Text>
            <Text style={body}>{erase.donateHelp}</Text>
            {election.state === 'loading' ? (
                <EraseRecipesWait
                    loaded={election.loaded}
                    {...(election.total === undefined ? {} : { total: election.total })}
                />
            ) : election.state === 'failed' ? (
                <Text style={body}>{erase.recipesError}</Text>
            ) : election.offered.length === 0 ? (
                <Text style={body}>{erase.donateEmpty}</Text>
            ) : (
                election.offered.map((recipe) => {
                    const checked = selected.has(recipe.id);

                    return (
                        <Pressable
                            key={recipe.id}
                            accessibilityRole="checkbox"
                            accessibilityLabel={recipe.title}
                            accessibilityState={{ checked }}
                            aria-checked={checked}
                            onPress={() => onToggleRecipe(recipe.id)}
                            style={styles.recipeRow}
                        >
                            <CheckBoxGlyph checked={checked} textRole="meta" />
                            <DesignText typeRole="meta">{recipe.title}</DesignText>
                        </Pressable>
                    );
                })
            )}

            {election.state === 'complete' ? <EraseDeletedRecipes groups={election.deleted} /> : null}

            <Text style={body}>{erase.phrasePrompt.replace('{phrase}', ACCOUNT_ERASURE_CONFIRMATION_PHRASE)}</Text>
            <TextInput
                accessibilityLabel={erase.phraseLabel}
                value={phrase}
                onChangeText={onPhraseChange}
                autoCapitalize="characters"
                autoCorrect={false}
                style={[styles.input, { color: colors.ink, borderColor: colors.lineControl }]}
            />

            <EraseConfirmWait waits={waitsForRecipes} ended={waitEnded} failed={election.state === 'failed'} />

            <DialogActions sideBySideFrom={400}>
                <Button variant="secondary" icon="x" width="fill" disabled={submitting} onPress={onCancel}>
                    {erase.cancel}
                </Button>
                <Button
                    {...(waitsForRecipes ? { description: erase.confirmWaits } : {})}
                    variant="destructive"
                    tone="confirm"
                    icon="trash"
                    width="fill"
                    busy={submitting}
                    disabled={!canConfirm}
                    onPress={onConfirm}
                >
                    {erase.confirm}
                </Button>
            </DialogActions>

            {submitting && <Text style={body}>{erase.busyLabel}</Text>}
            {submitError && !submitting && <Text style={[styles.error, danger]}>{erase.error}</Text>}
        </DialogFrame>
    );
};

const styles = StyleSheet.create({
    sectionHeading: { ...nativeTokens.type.cardTitle, marginTop: 4 },
    warningRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
    warning: { ...nativeTokens.type.body, flex: 1 },
    body: { ...nativeTokens.type.meta },
    recipeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingVertical: 4 },
    input: {
        borderWidth: 1,
        borderRadius: nativeTokens.radius.sm,
        paddingVertical: 8,
        paddingHorizontal: 12,
        // The field's old height (a 24 pt line, 16 pt of padding, two edges); its text is the TextInput primitive's.
        minHeight: 42,
    },
    error: { ...nativeTokens.type.meta },
});
