/**
 * @module @commise/features-account/danger/AccountEraseDialog.native — the NATIVE account-erasure dialog
 * (CR-002 / U4b). The React Native leaf of `AccountEraseDialog` — the
 * SAME controlled, render contract as the web leaf, so the two platforms can never drift
 * on behaviour. The flow hook decides when the destructive confirm is enabled.
 *
 * Renders nothing while `open` is false: the frame returns early rather than toggling `Modal`'s `visible`, because
 * under `react-native-web` a `Modal` keeps its portal content mounted across a `visible` toggle.
 *
 * The window, the scrim, the safe area, the keyboard and the card are the design system's `DialogFrame`
 * (`docs/design/compactHeightLayout.md` §9): sideways, the keyboard used to cover the phrase field and both actions,
 * with nothing to move them. Taps persist through the keyboard, so the first tap on Erase presses it. On a card too low
 * to hold the phrase field and the two buttons together, the buttons are the last item of the scroller, so the cook
 * reaches both by scrolling. The busy line and the error line sit at the end of the content, under the phrase field,
 * so a refused erase never changes the footer's height. The footer holds the buttons and, while they wait for the
 * recipes, the line that says why.
 *
 * @pattern Adapter over `@commise/ui/dialog-frame`.
 * @pattern Compound Components — the dialog nests the design system's `DialogFrame` parts (`DialogBody`,
 *     `DialogContent`, `DialogFooter`, `DialogActions`) and chooses between them from its own state, so each part keeps
 *     one job.
 */
import { useMessages } from '@commise/i18n/react';
import { Button } from '@commise/ui/button';
import { DialogActions } from '@commise/ui/dialog-actions';
import {
    DialogBody,
    DialogContent,
    DialogFooter,
    DialogFooterInBody,
    DialogFooterPinned,
    DialogFrame,
} from '@commise/ui/dialog-frame';
import { Icon } from '@commise/ui/icon';
import { LiveRegion } from '@commise/ui/live-region';
import { nativeTokens } from '@commise/ui/native';
import { Text as DesignText } from '@commise/ui/text';
import { useRevealedField } from '@commise/ui/field-reveal';
import { TextInput } from '@commise/ui/text-input';
import { useTheme } from '@commise/ui/theme';
import { useState, type FC } from 'react';
import { StyleSheet, View } from 'react-native';

import { ACCOUNT_ERASURE_CONFIRMATION_PHRASE } from '../erasure.js';
import { EraseConfirmWait } from './EraseConfirmWait.native.js';
import { EraseConfirmWaitLine } from './EraseConfirmWaitLine.native.js';
import { accountDangerMessages } from './messages.js';
import type { AccountEraseDialogProps } from './model.js';
import { useNearestOnFirstLayout } from './useNearestOnFirstLayout.native.js';

/** The hardware-back handler while Cancel is refused: the dialog stays open. */
const ignoreDismissal = (): void => undefined;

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
 * The failure line, in the danger colour. It is only seen: the dialog speaks a failure from its own region.
 *
 * @componentKind render
 */
const ErrorLine: FC<{ readonly line: string }> = ({ line }) => (
    <DesignText typeRole="meta" color="$dangerText">
        {line}
    </DesignText>
);

/**
 * The failure line of a press that was just refused: the same line, and it shows itself once, at its first layout
 * report. It is its own component, and not a flag on {@link ErrorLine}, because a prop that switches a behaviour on is
 * banned (`docs/CODING_STANDARDS.md` §11.1): the dialog chooses between the two from its own state.
 *
 * @sideEffect Asks the reveal host, once, to show the line if it is hidden.
 * @componentKind orchestration
 */
const RevealedErrorLine: FC<{ readonly line: string }> = ({ line }) => {
    const layout = useNearestOnFirstLayout();

    return (
        <View {...layout}>
            <ErrorLine line={line} />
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
    children,
    waitLine,
    announcement,
    phrase,
    onPhraseChange,
    errorLine,
    alert,
    confirm,
    cancel,
}) => {
    const { erase } = useMessages(accountDangerMessages);
    const [asked, setAsked] = useState(false);
    let answer = null;

    if (errorLine !== undefined) {
        answer = asked ? <RevealedErrorLine line={errorLine} /> : <ErrorLine line={errorLine} />;
    }

    // Spoken only for a press of this opening: a region that mounts with its text speaks at the opening on iOS.
    const busy = asked ? (
        <LiveRegion politeness="polite" typeRole="meta" tone="inkMuted">
            {erase.busyLabel}
        </LiveRegion>
    ) : (
        <DesignText typeRole="meta" color="$inkMuted">
            {erase.busyLabel}
        </DesignText>
    );

    const footer = (
        <DialogFooter>
            {waitLine === undefined ? null : <EraseConfirmWaitLine line={waitLine} />}
            <DialogActions sideBySideFrom={400}>
                <Button variant="secondary" icon="x" width="fill" disabled={cancel.disabled} onPress={cancel.onPress}>
                    {erase.cancel}
                </Button>
                <Button
                    {...(waitLine === undefined ? {} : { description: waitLine })}
                    variant="destructive"
                    tone="confirm"
                    icon="trash"
                    width="fill"
                    busy={confirm.busy}
                    disabled={confirm.disabled}
                    onPress={() => {
                        setAsked(true);
                        confirm.onPress();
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

                    {children}

                    <DesignText typeRole="meta" color="$inkMuted">
                        {erase.phrasePrompt.replace('{phrase}', ACCOUNT_ERASURE_CONFIRMATION_PHRASE)}
                    </DesignText>
                    <PhraseField phrase={phrase} onPhraseChange={onPhraseChange} />
                    {/* Before the wait's region: iOS speaks in the order of the tree, and an assertive text that came
                    second would cut off the polite one. */}
                    <LiveRegion politeness="assertive" occurrence={alert.occurrence} visuallyHidden>
                        {alert.line}
                    </LiveRegion>
                    <EraseConfirmWait spoken={waitLine ?? announcement} />
                    {confirm.busy ? busy : null}
                    {answer}
                </DialogContent>
                <DialogFooterInBody>{footer}</DialogFooterInBody>
            </DialogBody>
            <DialogFooterPinned>{footer}</DialogFooterPinned>
        </>
    );
};

/**
 * The erase dialog of one opening: it composes the design system's `DialogFrame` around the body and the footer in
 * `Parts`, and it refuses dismissal while `cancel` is disabled.
 *
 * @componentKind orchestration
 */
export const AccountEraseDialog: FC<AccountEraseDialogProps> = ({ open, ...parts }) => {
    const { erase } = useMessages(accountDangerMessages);

    return (
        // ⛔ No dismissal while `cancel` is disabled, as on web: the erasure that this dialog started is in flight.
        <DialogFrame
            open={open}
            onRequestClose={parts.cancel.disabled ? ignoreDismissal : parts.cancel.onPress}
            title={erase.title}
            role="dialog"
        >
            <Parts {...parts} />
        </DialogFrame>
    );
};

const styles = StyleSheet.create({
    warningRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
    input: {
        borderWidth: 1,
        borderRadius: nativeTokens.radius.sm,
        paddingVertical: 8,
        paddingHorizontal: 12,
        // The field's old height (a 24 pt line, 16 pt of padding, two edges); its text is the TextInput primitive's.
        minHeight: 42,
    },
});
