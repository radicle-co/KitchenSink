/**
 * @module @commise/ui/sheet — the native sheet's skeleton, a bottom-anchored panel (native only: the web sheet's
 * panel is `SheetPanel.tsx`, a different shape with different props): the title row with Close, the toolbar, the scroll region
 * and the footer (`docs/design/ingredientSpecialization.md` §S8.1).
 *
 * It alone applies the collapse. On native, focus is not read: a sheet with a toolbar holds no other text input
 * (`SheetProps.children`), so an open keyboard in such a sheet means focus is in the toolbar's controls. Collapsed,
 * the title is visually hidden (the dialog is still named by it), the heading moves into the title row, and the
 * footer hides. ⛔ Close and the controls never change position in the tree, so the focused input never remounts.
 *
 * The footer is pinned below the scroll region until everything pinned above the region (the title row and the toolbar)
 * and the footer together take more than half the sheet (`isFooterUnpinned`, owner ruling on I7); past that it becomes
 * the scroll region's last child and scrolls with the content, while Close stays pinned in the title row. Heights come
 * from `onLayout` (`usePinnedFooter`, `@commise/ui/layout`), and the region sits in `PinnedFooterScrollRegion`, which
 * keeps it one control tall through the layout pass that decision lags (issue #192). A footer that holds a
 * `DialogActions` changes height with its form, so the panel holds the actions' width memento above the move
 * (`dialogActions/dialogActionsWidth.ts`) and wraps only the footer in it: the remounted actions start as the form they
 * had, and `layout/pinnedFooter.ts`'s no-flip-back argument holds. ⚠️ Moving
 * the footer remounts it, so a screen-reader cursor resting on `Done` is lost when a rotation or the keyboard flips
 * the decision; React Native has no sticky footer in a plain `ScrollView` that would keep the node in place.
 *
 * It owns the device insets: the whole sheet by the part of each side inset it reaches (`sheetSideInsetPadding`); the
 * footer by the bottom inset, or, with no footer, the end of the scroll region. The top inset is the backdrop's. A downward swipe on the title row or the toolbar's
 * heading row dismisses it; the scroll region keeps its own scrolling.
 *
 * It reads the device's insets, width and keyboard, holds no domain state, and moves the footer and the toolbar
 * heading with the keyboard.
 *
 * It hosts the field reveal over its one scroll region: a field there is shown by the shared host
 * (`useFieldRevealHost`), and a focused field carries the footer as the `end` of its request, so the field and the
 * footer's actions show together when they fit. A field the screen named (a refused Done) has the keyboard put away
 * first, so the cook sees the field and the message under it with no keyboard over them. The toolbar and the footer sit
 * outside the region that answers.
 *
 * @pattern Template Method — the fixed chrome, with host-supplied steps (heading, controls, children, footer)
 * @pattern Mediator — the panel hosts the field reveal over its one scroller, and names its unpinned footer as the end
 * @pattern Decorator — `keyboardDownOnTarget` puts the keyboard away before a `target` request reaches the host
 */
import { useEffect, useRef, useState, type FC, type ReactNode, type RefObject } from 'react';
import { Animated, Keyboard, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import type { TamaguiTextElement } from 'tamagui';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { visuallyHidden } from '../accessibility/visuallyHidden.native.js';
import { DialogActionsWidthContext, useDialogActionsWidthMemento } from '../dialogActions/dialogActionsWidth.js';
import { IconButton } from '../iconButton/IconButton.native.js';
import { FieldRevealContext, type FieldRevealer } from '../fieldReveal/fieldRevealContext.js';
import { revealScrollerOf, type RevealScroller } from '../fieldReveal/measureField.native.js';
import { RevealSpacer } from '../fieldReveal/RevealSpacer.native.js';
import { useFieldRevealHost } from '../fieldReveal/useFieldRevealHost.native.js';
import { useRevealEnd } from '../fieldReveal/useRevealEnd.native.js';
import { useFocusTarget } from '../focusRequest/useFocusTarget.js';
import { moveScreenReaderFocus } from '../screenReaderFocus/moveScreenReaderFocus.native.js';
import { useScreenReaderFocusOnSignal } from '../screenReaderFocus/useScreenReaderFocusOnSignal.native.js';
import { Text } from '../text/Text.native.js';
import { surfaceFill } from '../surfaceTone/surfaceFill.js';
import { ToneScope } from '../surfaceTone/ToneScope.native.js';
import { useTheme } from '../theme/useTheme.native.js';
import { radius, spacing } from '../tokens/scale.js';
import { isToolbarCollapsed } from './onScreenKeyboard.js';
import type { SheetProps } from './props.js';
import {
    SHEET_EDGE_PADDING_DP,
    SHEET_HANDLE,
    sheetIsCentred,
    sheetSideInsetPadding,
    sheetWidthStyle,
} from './sheetPresentation.js';
import { PinnedFooterScrollRegion } from '../layout/PinnedFooterScrollRegion.native.js';
import { usePinnedFooter } from '../layout/usePinnedFooter.native.js';
import { useKeyboardShown } from '../layout/useKeyboardShown.native.js';
import type { SheetSnackbarMeasures } from './sheetSnackbarFacts.js';
import { useSwipeToDismiss } from './useSwipeToDismiss.native.js';

export interface BottomSheetPanelProps extends Pick<
    SheetProps,
    'title' | 'titleFocusId' | 'closeLabel' | 'size' | 'presentation' | 'busy' | 'toolbar' | 'footer'
> {
    readonly children: ReactNode;
    /**
     * Called with each height the panel measures, so the sheet can tell the snackbar where to sit
     * (`SheetSnackbarMeasures`): the footer's and the frame's heights include the bottom inset.
     */
    readonly onMeasure?: (measure: Partial<SheetSnackbarMeasures>) => void;
    /** Advances each time the Modal shows; the title takes screen-reader focus on each advance. */
    readonly focusSignal: number;
    /** Where the cursor lands on open (`SheetProps.screenReaderLanding`); read once, when the panel mounts for an opening. */
    readonly screenReaderLanding?: SheetProps['screenReaderLanding'];
    /** The platform's reduce-motion answer, for the swipe's snap-back. */
    readonly reduceMotion: boolean | undefined;
    /** Where the scroll region starts, in dp: the position the cook left it at when the sheet was set aside. 0: the top. */
    readonly restoreScrollY: number;
    /** The cook let go of the scroll region at `y`. */
    readonly onScrollSettled: (y: number) => void;
    /** The Close control. */
    readonly onClose: () => void;
    /** A swipe down on the handle and the title row went past its threshold. */
    readonly onSwipeDismiss: () => void;
}

/**
 * The region's revealer: the host's, with the keyboard put away before a `target` (a named field is not one the cook
 * chose to type in).
 *
 * @sideEffect Puts the keyboard away on a `target` request.
 * @param host - The scroll region's revealer.
 * @returns The revealer for the fields in the region.
 */
const keyboardDownOnTarget =
    (host: FieldRevealer): FieldRevealer =>
    (request) => {
        if (request.kind === 'target') {
            Keyboard.dismiss();
        }

        return host(request);
    };

/** The grab handle. A centred dialog has no bottom edge to drag from, so it draws none. */
const GrabHandle: FC<{ readonly centred: boolean; readonly fill: string }> = ({ centred, fill }) =>
    centred ? null : (
        <View
            aria-hidden
            importantForAccessibility="no-hide-descendants"
            style={[styles.handle, { backgroundColor: fill }]}
        />
    );

/**
 * The body's fields name the footer as the `end` of a focus request, read when the host measures: with the footer pinned
 * its node is null, the read fails, and the field is shown alone. It sits under the host's provider because the end
 * wraps the host's revealer.
 *
 * @componentKind orchestration
 */
const FooterEndScope: FC<{ readonly footerEnd: RefObject<View | null>; readonly children: ReactNode }> = ({
    footerEnd,
    children,
}) => {
    const revealer = useRevealEnd(footerEnd);

    return <FieldRevealContext.Provider value={revealer}>{children}</FieldRevealContext.Provider>;
};

/**
 * @componentKind orchestration
 */
export const BottomSheetPanel: FC<BottomSheetPanelProps> = ({
    title,
    titleFocusId,
    closeLabel,
    size,
    presentation = 'sheet',
    busy = false,
    toolbar,
    footer,
    children,
    onMeasure,
    focusSignal,
    screenReaderLanding = 'title',
    reduceMotion,
    restoreScrollY,
    onScrollSettled,
    onClose,
    onSwipeDismiss,
}) => {
    const insets = useSafeAreaInsets();
    const theme = useTheme();
    const { colors } = theme;
    const { width } = useWindowDimensions();
    const centred = sheetIsCentred(presentation, width);
    const keyboardShown = useKeyboardShown();
    const collapsed = toolbar !== undefined && isToolbarCollapsed(keyboardShown, true);
    // The panel mounts once per opening, so the landing is the one the opening asked for: a later change must not move the
    // cursor. `content` gives the hook a signal that never advances, so the title takes nothing.
    const [landing] = useState(screenReaderLanding);
    const titleRef = useScreenReaderFocusOnSignal<TamaguiTextElement>(landing === 'title' ? focusSignal : 0);
    // A host's request for the title's id moves the cursor too (native reports no keyboard focus, so `take` says false).
    useFocusTarget(titleFocusId, () => {
        moveScreenReaderFocus(titleRef.current);

        return false;
    });
    const { panHandlers, translateY } = useSwipeToDismiss(onSwipeDismiss, reduceMotion);
    const pinning = usePinnedFooter();
    // The width a `DialogActions` footer last measured, held ABOVE the footer's remount (the I7 move), so it comes back as
    // the form it had and the footer does not change height across the move. Wraps the footer only, never the body.
    const actionsWidth = useDialogActionsWidthMemento();
    // A node handle: putting a scroll position back has no declarative form.
    const scroller = useRef<ScrollView>(null);

    // The scroll region's field reveal. Its scroller is read when a request arrives, never in render: the ref is set
    // after it.
    const [region] = useState<{ readonly current: RevealScroller | null }>(() => ({
        get current() {
            return revealScrollerOf(scroller.current);
        },
    }));
    const reveal = useFieldRevealHost(region);
    const [regionReveal] = useState(() => keyboardDownOnTarget(reveal.revealer));
    // The unpinned footer's node: the focus request's `end`, so the field and the footer show together when they fit. A
    // pinned footer has no node here (it sits outside the scroller), so its end fails to read and the field is shown alone.
    const footerEnd = useRef<View>(null);

    // The position the panel opened with. Held in state so a later change of the prop (the cook's own scrolling is reported
    // back as it settles) is not read again: it must not be fought.
    const [initialScrollY] = useState(restoreScrollY);

    // @sideEffect Puts the scroll region back where the cook left it, once, when the panel appears.
    useEffect(() => {
        if (initialScrollY > 0) {
            scroller.current?.scrollTo({ y: initialScrollY, animated: false });
        }
    }, [initialScrollY]);
    // With a keyboard open, the keyboard, not the navigation bar, sits under the sheet: its inset is wasted space.
    const endPadding = { paddingBottom: SHEET_EDGE_PADDING_DP + (keyboardShown ? 0 : insets.bottom) };
    // ONE footer view, placed below the scroll region while pinned and as its last child once unpinned. It carries the
    // bottom inset in both places, and reports its height from either, so the decision reads the same footer.
    const footerView =
        footer === undefined || collapsed ? null : (
            <View
                ref={pinning.unpinned ? footerEnd : undefined}
                style={[styles.footer, endPadding, { borderTopColor: colors.lineDivider }]}
                onLayout={(event) => {
                    pinning.onFooterLayout(event);
                    onMeasure?.({ footerHeight: event.nativeEvent.layout.height });
                }}
            >
                <DialogActionsWidthContext.Provider value={actionsWidth}>{footer}</DialogActionsWidthContext.Provider>
            </View>
        );

    return (
        <ToneScope tone="paperOverlay">
            <Animated.View
                role="dialog"
                collapsable={false}
                aria-busy={busy || undefined}
                style={[
                    styles.sheet,
                    { backgroundColor: surfaceFill(theme, 'paperOverlay') },
                    sheetWidthStyle(width, presentation),
                    centred ? styles.centredCard : null,
                    size === 'content' ? styles.content : styles.full,
                    {
                        paddingLeft: sheetSideInsetPadding(width, insets.left, presentation),
                        paddingRight: sheetSideInsetPadding(width, insets.right, presentation),
                        transform: [{ translateY }],
                    },
                ]}
                onLayout={(event) => {
                    pinning.onFrameLayout(event);
                    onMeasure?.({ panelHeight: event.nativeEvent.layout.height });
                }}
            >
                {/* Everything pinned above the scroll region, measured as one block. Collapsed, it reports nothing, so
                the height from before the collapse is kept and the footer comes back where it was. */}
                <View onLayout={collapsed ? undefined : pinning.onTopLayout}>
                    {/* The swipe zone: the grab handle and the title row, so a drag that starts on the handle dismisses
                    with the same thresholds. The handle is decorative; the labelled Close button stays the accessible way
                    out (WCAG 2.5.7). */}
                    <View {...panHandlers}>
                        <GrabHandle centred={centred} fill={colors.lineDivider} />
                        <View style={styles.titleRow} testID="sheetTitleRow">
                            <View style={styles.titleBox}>
                                <Text
                                    ref={titleRef}
                                    role="heading"
                                    typeRole="barTitle"
                                    {...(collapsed ? { style: visuallyHidden } : {})}
                                >
                                    {title}
                                </Text>
                                {collapsed ? toolbar.heading : null}
                            </View>
                            <IconButton icon="x" tone="inkMuted" accessibilityLabel={closeLabel} onPress={onClose} />
                        </View>
                    </View>
                    {toolbar === undefined ? null : (
                        <View style={styles.toolbar}>
                            <View {...panHandlers}>{collapsed ? null : toolbar.heading}</View>
                            {toolbar.controls}
                        </View>
                    )}
                </View>
                <PinnedFooterScrollRegion>
                    <ScrollView
                        ref={scroller}
                        onLayout={(event) => {
                            reveal.onViewportLayout(event);
                            onMeasure?.({ viewportHeight: event.nativeEvent.layout.height });
                        }}
                        keyboardShouldPersistTaps="handled"
                        onScrollEndDrag={(event) => onScrollSettled(event.nativeEvent.contentOffset.y)}
                        onMomentumScrollEnd={(event) => onScrollSettled(event.nativeEvent.contentOffset.y)}
                    >
                        <View
                            style={[styles.scrollContent, footer === undefined ? endPadding : null]}
                            onLayout={(event) => onMeasure?.({ contentHeight: event.nativeEvent.layout.height })}
                        >
                            <FieldRevealContext.Provider value={regionReveal}>
                                <FooterEndScope footerEnd={footerEnd}>{children}</FooterEndScope>
                            </FieldRevealContext.Provider>
                        </View>
                        {pinning.unpinned ? footerView : null}
                        {reveal.spacer === null ? null : <RevealSpacer {...reveal.spacer} />}
                    </ScrollView>
                </PinnedFooterScrollRegion>
                {pinning.unpinned ? null : footerView}
            </Animated.View>
        </ToneScope>
    );
};

const styles = StyleSheet.create({
    sheet: {
        borderTopLeftRadius: radius.xl,
        borderTopRightRadius: radius.xl,
        overflow: 'hidden',
    },
    content: { maxHeight: '100%' },
    // A centred dialog rounds all four corners: it floats clear of the screen's foot.
    centredCard: { borderBottomLeftRadius: radius.xl, borderBottomRightRadius: radius.xl },
    full: { height: '100%' },
    // `radius.full` draws the same pill the owner's 3 pt radius draws on a 5 pt bar, and stays on the radius scale.
    handle: { ...SHEET_HANDLE, alignSelf: 'center', borderRadius: radius.full },
    titleRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        paddingLeft: SHEET_EDGE_PADDING_DP,
        paddingRight: spacing[1],
    },
    titleBox: { flex: 1, minWidth: 0, paddingTop: spacing[3] },
    toolbar: { paddingHorizontal: SHEET_EDGE_PADDING_DP, paddingTop: spacing[2], gap: spacing[2] },
    scrollContent: {
        paddingHorizontal: SHEET_EDGE_PADDING_DP,
        paddingTop: spacing[2],
        paddingBottom: SHEET_EDGE_PADDING_DP,
    },
    footer: {
        borderTopWidth: StyleSheet.hairlineWidth,
        paddingHorizontal: SHEET_EDGE_PADDING_DP,
        paddingTop: SHEET_EDGE_PADDING_DP,
    },
});
