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
 * with nothing to move them. Taps persist through the keyboard, so the first tap on Erase presses it. On a card too low
 * to hold the phrase field and the two buttons together, the buttons are the last item of the scroller, so the cook
 * reaches both by scrolling. The busy line and the error line sit at the end of the content, under the phrase field,
 * so the footer holds only the buttons and never changes height when an erase is refused.
 *
 * @pattern Adapter over `@commise/ui/dialog-frame` around the same `confirmsErasurePhrase` Specification, so the phrase
 *     gate is one rule rather than one per platform.
 * @pattern Compound Components — the dialog nests the design system's `DialogFrame` parts (`DialogBody`,
 *     `DialogContent`, `DialogFooter`, `DialogActions`) and chooses between them from its own state, so each part keeps
 *     one job.
 * @pattern The `recipesLoading` / `recipesError` booleans are DISPLAY DERIVATION of one donate-election slot, exactly
 *     as on web — same dialog, same gate, same actions in every branch.
 */
import { useMessages } from '@commise/i18n/react';
import { Button } from '@commise/ui/button';
import { CheckBoxGlyph } from '@commise/ui/check-box-glyph';
import { DialogActions } from '@commise/ui/dialog-actions';
import { DialogBody, DialogContent, DialogFooter, DialogFrame, useDialogFooterScrolls } from '@commise/ui/dialog-frame';
import { Icon } from '@commise/ui/icon';
import { LiveRegion } from '@commise/ui/live-region';
import { nativeTokens } from '@commise/ui/native';
import { Text as DesignText } from '@commise/ui/text';
import { useRevealedField } from '@commise/ui/field-reveal';
import { TextInput } from '@commise/ui/text-input';
import { useTheme } from '@commise/ui/theme';
import { useState, type FC } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ACCOUNT_ERASURE_CONFIRMATION_PHRASE, confirmsErasurePhrase } from '../erasure.js';
import { ErasePrivateFoodsNotice } from './ErasePrivateFoodsNotice.native.js';
import { accountDangerMessages } from './messages.js';
import type { AccountEraseDialogProps } from './model.js';
import { useNearestOnFirstLayout } from './useNearestOnFirstLayout.native.js';

/** The hardware-back handler while submitting: the dialog stays open. */
const ignoreDismissal = (): void => undefined;

/** The one-line notice that stands in for the recipe list. */
type RecipeNotice = 'loading' | 'error' | 'empty';

/** The message key each notice reads. */
const NOTICE_MESSAGE = {
    loading: 'recipesLoadingLabel',
    error: 'recipesError',
    empty: 'donateEmpty',
} as const satisfies Record<RecipeNotice, string>;

/** Props for {@link PhraseField}. */
interface PhraseFieldProps {
    readonly phrase: string;
    readonly onPhraseChange: (phrase: string) => void;
}

/**
 * The confirmation phrase field, held in view while it has focus. It is its own component, rendered under
 * `DialogBody`, because the reveal request goes to the nearest host above the caller of `useRevealedField`: called in
 * the dialog itself, it would read the context ABOVE the body's host, where nothing is listening.
 *
 * @componentKind render
 */
const PhraseField: FC<PhraseFieldProps> = ({ phrase, onPhraseChange }) => {
    const { erase } = useMessages(accountDangerMessages);
    // Colour from the theme at render (D15), as the web twin's role utilities.
    const { colors } = useTheme();

    return (
        <TextInput
            accessibilityLabel={erase.phraseLabel}
            value={phrase}
            onChangeText={onPhraseChange}
            autoCapitalize="characters"
            autoCorrect={false}
            style={[styles.input, { color: colors.ink, borderColor: colors.lineControl }]}
            {...useRevealedField()}
        />
    );
};

/**
 * Which notice replaces the recipe list, or none when the list shows. Pure.
 *
 * @param state - The donate-election slot's display derivation, and whether it holds no recipe.
 * @returns The notice to show, loading before error before empty, or undefined.
 */
const recipeNoticeOf = (state: {
    readonly recipesLoading: boolean;
    readonly recipesError: boolean;
    readonly empty: boolean;
}): RecipeNotice | undefined => {
    if (state.recipesLoading) {
        return 'loading';
    }

    if (state.recipesError) {
        return 'error';
    }

    return state.empty ? 'empty' : undefined;
};

/**
 * The refused-erase line: an alert, in the danger colour.
 *
 * @componentKind render
 */
const ErrorLine: FC = () => {
    const { erase } = useMessages(accountDangerMessages);

    return (
        <DesignText role="alert" typeRole="meta" color="$dangerText">
            {erase.error}
        </DesignText>
    );
};

/**
 * The error line of a press that was just refused: the same line, and it shows itself once, at its first layout
 * report. It is its own component, and not a flag on {@link ErrorLine}, because a prop that switches a behaviour on is
 * banned (`docs/CODING_STANDARDS.md` §11.1): the dialog chooses between the two from its own state.
 *
 * @sideEffect Asks the reveal host, once, to show the line if it is hidden.
 * @componentKind orchestration
 */
const RevealedErrorLine: FC = () => {
    const line = useNearestOnFirstLayout();

    return (
        <View {...line}>
            <ErrorLine />
        </View>
    );
};

/**
 * The body and the footer of one opening, placed by the frame's footer rule: ONE `footer` element, placed after the
 * content inside the scroller when the footer scrolls and under the body when it is pinned. It mounts once per
 * opening, so `asked` starts false each time: a dialog that opens with an old error stays at its title, and only a
 * press in THIS opening that is refused shows the line. It holds the one fact that Erase was pressed in this opening.
 *
 * @componentKind orchestration
 */
const Parts: FC<Omit<AccountEraseDialogProps, 'open'>> = ({
    donatableRecipes,
    blockedRecipes = [],
    recipesLoading = false,
    recipesError = false,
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
    const footerScrolls = useDialogFooterScrolls();
    const [asked, setAsked] = useState(false);
    const answer = asked ? <RevealedErrorLine /> : <ErrorLine />;
    const canConfirm = confirmsErasurePhrase(phrase) && !submitting;
    const notice = recipeNoticeOf({ recipesLoading, recipesError, empty: donatableRecipes.length === 0 });
    const selected = new Set(selectedRecipeIds);
    const footer = (
        <DialogFooter>
            <DialogActions sideBySideFrom={400}>
                <Button variant="secondary" icon="x" width="fill" disabled={submitting} onPress={onCancel}>
                    {erase.cancel}
                </Button>
                <Button
                    variant="destructive"
                    tone="confirm"
                    icon="trash"
                    width="fill"
                    busy={submitting}
                    disabled={!canConfirm}
                    onPress={() => {
                        setAsked(true);
                        onConfirm();
                    }}
                >
                    {erase.confirm}
                </Button>
            </DialogActions>
        </DialogFooter>
    );

    return (
        <>
            <DialogBody>
                <DialogContent>
                    {/* As the Close dialog's body: `inkMuted`, with the danger colour on a glyph and not on the whole
                    sentence, so colour is not the only cue (W-24; `buildSpec.md` §10). */}
                    <View style={styles.warningRow}>
                        <Icon name="triangleAlert" size={20} tone="dangerText" />
                        <DesignText typeRole="body" color="$inkMuted" flex={1}>
                            {erase.warning}
                        </DesignText>
                    </View>
                    <DesignText typeRole="meta" color="$inkMuted">
                        {erase.distinction}
                    </DesignText>

                    <DesignText role="heading" typeRole="cardTitle" marginTop="$1">
                        {erase.donateHeading}
                    </DesignText>
                    <DesignText typeRole="meta" color="$inkMuted">
                        {erase.donateHelp}
                    </DesignText>
                    {notice === undefined ? (
                        donatableRecipes.map((recipe) => {
                            const checked = selected.has(recipe.id);

                            return (
                                <Pressable
                                    key={recipe.id}
                                    accessibilityRole="checkbox"
                                    accessibilityLabel={recipe.title}
                                    accessibilityState={{ checked }}
                                    aria-checked={checked}
                                    onPress={() => {
                                        onToggleRecipe(recipe.id);
                                    }}
                                    style={styles.recipeRow}
                                >
                                    <CheckBoxGlyph checked={checked} textRole="meta" />
                                    <DesignText typeRole="meta">{recipe.title}</DesignText>
                                </Pressable>
                            );
                        })
                    ) : (
                        <DesignText typeRole="meta" color="$inkMuted">
                            {erase[NOTICE_MESSAGE[notice]]}
                        </DesignText>
                    )}

                    <ErasePrivateFoodsNotice recipes={blockedRecipes} />

                    <DesignText typeRole="meta" color="$inkMuted">
                        {erase.phrasePrompt.replace('{phrase}', ACCOUNT_ERASURE_CONFIRMATION_PHRASE)}
                    </DesignText>
                    <PhraseField phrase={phrase} onPhraseChange={onPhraseChange} />
                    {submitting ? (
                        <LiveRegion politeness="polite" typeRole="meta" tone="inkMuted">
                            {erase.busyLabel}
                        </LiveRegion>
                    ) : null}
                    {submitError && !submitting ? answer : null}
                </DialogContent>
                {footerScrolls ? footer : null}
            </DialogBody>
            {footerScrolls ? null : footer}
        </>
    );
};

/**
 * The erase dialog of one opening: it composes the design system's `DialogFrame` around the body and the footer in
 * `Parts`, and it refuses dismissal while an erasure is submitting.
 *
 * @componentKind orchestration
 */
export const AccountEraseDialog: FC<AccountEraseDialogProps> = ({ open, submitting = false, onCancel, ...rest }) => {
    const { erase } = useMessages(accountDangerMessages);

    return (
        // ⛔ No dismissal while `submitting`, as on web: the caller's erasure is still in flight, and dismissing
        // unmounts the caller that finishes it.
        <DialogFrame
            open={open}
            onRequestClose={submitting ? ignoreDismissal : onCancel}
            title={erase.title}
            role="dialog"
        >
            <Parts {...rest} submitting={submitting} onCancel={onCancel} />
        </DialogFrame>
    );
};

const styles = StyleSheet.create({
    warningRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
    recipeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingVertical: 4 },
    input: {
        borderWidth: 1,
        borderRadius: nativeTokens.radius.sm,
        paddingVertical: 8,
        paddingHorizontal: 12,
        // The field's old height (a 24 pt line, 16 pt of padding, two edges); its text is the TextInput primitive's.
        minHeight: 42,
    },
});
