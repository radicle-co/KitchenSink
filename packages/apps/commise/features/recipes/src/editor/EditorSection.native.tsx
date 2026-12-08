/**
 * @module @commise/features-recipes/editor — one native editor section (build spec §7.1, §7.10, §7.12): the heading
 * row (the section's heading, then its own controls), then the body.
 *
 * ⛔ The screen renders each section as a DIRECT child of the scroller's content (blueprint A7), where it reports its
 * layout to the `ScrollHost`; this leaf is that section's content. A jump moves the screen-reader cursor to the heading
 * when `focusSignal` advances — the host holds no heading refs, so the heading takes the cursor itself.
 *
 * It provides `SectionPresenceContext` to its body. The focus move is the design system's
 * `useScreenReaderFocusOnSignal`.
 *
 * @pattern Adapter over the screen-reader focus move — its ref is the hook's, attached to the heading it moves to
 * @pattern Provider — tells the leaves inside whether it is the section the cook is in, through
 *     `SectionPresenceContext`
 */
import { nativeTokens } from '@commise/ui/native';
import { useScreenReaderFocusOnSignal } from '@commise/ui/screen-reader-focus';
import { Text } from '@commise/ui/text';
import { touchFloor } from '@commise/ui/layout';
import type { ComponentRef, FC } from 'react';
import { StyleSheet, View } from 'react-native';

import type { EditorSectionProps } from './frameProps.js';
import { SectionPresenceContext } from './sectionPresence.js';

/**
 * One section of the native editor.
 *
 * @componentKind orchestration
 */
export const EditorSection: FC<EditorSectionProps> = ({ title, action, focusSignal = 0, current, children }) => {
    const heading = useScreenReaderFocusOnSignal<ComponentRef<typeof Text>>(focusSignal);

    return (
        <View style={styles.section}>
            <View style={styles.headingRow}>
                <Text ref={heading} role="heading" typeRole="sectionTitle" color="$ink" flexShrink={1}>
                    {title}
                </Text>
                {action}
            </View>
            <SectionPresenceContext value={current}>{children}</SectionPresenceContext>
        </View>
    );
};

const styles = StyleSheet.create({
    section: { gap: nativeTokens.spacing[4] },
    // Wrap: at 200% text the heading and its action can be wider than the row. Unwrapped, the action keeps its width
    // and the heading shrinks to a sliver, breaking inside a word ("Ste" / "ps"); wrapped, the action drops under it.
    headingRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        columnGap: nativeTokens.spacing[2],
        rowGap: nativeTokens.spacing[1],
        minHeight: touchFloor(),
    },
});
