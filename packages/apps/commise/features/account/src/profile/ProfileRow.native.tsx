/**
 * @module @commise/features-account/profile/ProfileRow — a pressable Profile row (native): 56 pt, the label, its value,
 * an optional hint, and a chevron when it opens something (`buildSpec.md` §9.1). A row with a value draws the label and
 * the value as a `LabelValuePair`: the value wraps and never truncates, and it stacks under the label when the row has too
 * little room for the text size (designer ruling 2026-11-01, `nativeBoards/designAnswers.md`). The chevron stays at the
 * row's end either way.
 *
 * One control: the whole row is the button, its hint inside it. The danger tone changes the TEXT colour only, and sign
 * out is `ink`. Busy disables the row and exposes `busy` to a screen reader. Inert (its action is done) ignores the press and reads as
 * disabled, with no busy state and no dimming. The row keeps its React Native press frame; its text is the design
 * system's capped `Text` in theme colour keys (ADR-0080).
 * The web `href` is ignored: native has no URL for a row.
 *
 * Props → JSX, apart from one accessibility-focus adapter.
 *
 * @pattern Adapter over React Native's accessibility focus API — the row takes the reading cursor back when the host's
 *     `focusSignal` advances (`useScreenReaderFocusOnSignal`), because React Native cannot read where the cursor was
 */
import { Icon } from '@commise/ui/icon';
import { useScreenReaderFocusOnSignal } from '@commise/ui/screen-reader-focus';
import { Text } from '@commise/ui/text';
import { nativeTokens } from '@commise/ui/native';
import type { FC } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { View as Stack } from 'tamagui';

import { spokenRowHint } from './model.js';
import type { ProfileRowProps } from './props.js';
import { usePressFill } from '@commise/ui/surface-tone';
import { LabelValuePair } from './LabelValuePair.native.js';

/**
 * The pressable row.
 *
 * @componentKind render
 */
export const ProfileRow: FC<ProfileRowProps> = ({
    label,
    value,
    hint,
    spokenHint,
    tone,
    chevron,
    busy = false,
    inert = false,
    onPress,
    focusSignal = 0,
}) => {
    const wash = usePressFill();
    const row = useScreenReaderFocusOnSignal<View>(focusSignal);

    const labelText = (
        <Text typeRole="body" color={tone === 'danger' ? '$dangerText' : '$ink'}>
            {label}
        </Text>
    );
    const hintText =
        hint === undefined ? null : (
            <Text typeRole="caption" color="$inkMuted">
                {hint}
            </Text>
        );

    return (
        <Pressable
            ref={row}
            role="button"
            // Named by the label alone; the value and the hint are what a screen reader adds after the name.
            aria-label={label}
            accessibilityHint={spokenRowHint([value, hint, spokenHint])}
            accessibilityState={{ busy }}
            aria-busy={busy}
            disabled={busy || inert}
            onPress={onPress}
            style={({ pressed }) => [styles.row, pressed ? { backgroundColor: wash } : null]}
        >
            {value === undefined ? (
                <View style={styles.text}>
                    {labelText}
                    {hintText}
                </View>
            ) : (
                // The line stays out of the pair: a label beside a value never shrinks, so a long one would push it out.
                <Stack flex={1} minWidth={0} gap="$1">
                    <LabelValuePair label={labelText} value={value} />
                    {hintText}
                </Stack>
            )}
            {chevron ? <Icon name="chevronRight" size={20} tone="inkMuted" /> : null}
        </Pressable>
    );
};

const styles = StyleSheet.create({
    row: {
        minHeight: 56,
        flexDirection: 'row',
        alignItems: 'center',
        gap: nativeTokens.spacing[3],
        paddingHorizontal: nativeTokens.spacing[4],
        paddingVertical: nativeTokens.spacing[2],
    },
    text: { flex: 1, minWidth: 0 },
});
