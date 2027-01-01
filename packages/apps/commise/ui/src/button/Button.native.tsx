/**
 * @module @commise/ui/button — the native design-system {@link Button} (React Native).
 *
 * Mirrors the web leaf's contract and states with a RN `StyleSheet` (`docs/design/uiOverhaul/buildSpec.md` §1.10): the
 * Registry glyph for its meaning beside its label, on the surface its tier and size select. The accessible button is
 * the {@link PressScale} `Pressable` this leaf composes — one accessibility element (`accessibilityRole="button"` + a
 * label-derived name) that also gives the pill its motion-safe press-scale, which is the native pressed state (§1.9).
 * The glyph sits in a hidden slot, so the label alone is the name; it is drawn in the label's colour except where the
 * glyph role table or the `action` glyph tone parts the two.
 *
 * - **Sizes** (§1.6): 52, 44 and 36 visual points, each rounded to HALF its height (E2 I2: a wrapped label stays
 *   inside the curve). On Android every 44 is 48 dp: `md` grows to 48, and `sm`'s hit area does. `sm` is hit at 44
 *   (48) by a transparent frame around the 36 pt pill, so the target is measurable rather than a `hitSlop`.
 * - **Inline padding** is web's base step, 12 points on every tier and size, so three actions fit a 320 pt row.
 * - **Type**: the label is the `cardTitle` role (16/20/600, owner ruling B1) — one registered Inter face per weight and never a `fontWeight` (§1.5),
 *   which on Android resolves to a synthesised or system bold instead of the face.
 * - **Press**: the pill scales to 0.98 (`PressScale`, skipped under reduce-motion) AND paints its press fill
 *   (`buttonSurfacePaint`: the press of the surface it sits on, `actionPressed` on primary). A pill that paints a paper
 *   fill of its own presses to the paper wash where the surface's ink is not the page's, and its label takes that fill's
 *   ink (`pillToneOf`, `componentFixes.md` §10c); the glyph and spinner read the scheme theme and do not follow the tone.
 *   The paint is not gated by reduce-motion, so a quiet or ghost button always answers the touch.
 * - **Busy** swaps the glyph slot for an `ActivityIndicator` in place and disables the control; **disabled** dims to
 *   40%.
 *
 * Every tier is ONE flat surface (the owner removed the primary gradient): the `action` fill, neutral secondary,
 * surface-less ghost and quiet (an `actionText` label; an `ink` label with an `actionText` glyph), and destructive's danger label (filled
 * `danger` only in its `confirm` tone). Each colour comes
 * from `useTheme()` at render, so the button repaints in the dark scheme; the static sheet holds layout only (D15).
 *
 * @pattern Discriminated union (`ButtonProps`) rendered with a `StyleSheet`, composing `PressScale` — which owns the
 *     `Pressable`, so the accessible button is ONE element rather than a nested pair.
 * @pattern Ambient Context — consumer of the surface tone, and for a pill with a fill of its own the provider of the
 *     fill's tone to its label (`ToneScope`).
 * @pattern Adapter over the screen-reader focus API — a level-triggered focus request (a host's
 *     `focusRequested`, or the screen's store by `focusId`) moves the cursor to the
 *     `Pressable` through `PressScale`'s handle (`AccessibilityInfo.sendAccessibilityEvent` has no declarative form).
 */
import { useRef, type FC, type ReactNode } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';

import { ToneScope } from '../surfaceTone/ToneScope.native.js';
import { useSurfaceTone } from '../surfaceTone/surfaceToneContext.js';
import { useFocusRequest } from '../focusRequest/useFocusRequest.js';
import { useFocusTarget } from '../focusRequest/useFocusTarget.js';
import { Icon } from '../icon/Icon.native.js';
import { Elevated } from '../elevation/Elevated.native.js';
import { Spinner } from '../spinner/Spinner.native.js';
import { FONT_SCALE_CAP } from '../text/fontScaleCap.js';
import { useTextScale } from '../text/useTextScale.native.js';
import { touchFloor } from '../layout/touchFloor.native.js';
import type { Role } from '../tokens/colors.js';
import { useTheme } from '../theme/useTheme.native.js';
import { PressScale } from '../pressScale/index.js';
import { moveScreenReaderFocus } from '../screenReaderFocus/moveScreenReaderFocus.native.js';
import { dimmedOpacity } from '../tokens/scale.js';
import { BUTTON_GLYPH_SIZE, BUTTON_LABEL_ROLE, glyphToneOf, surfaceOf, type ButtonProps } from './props.js';
import { pillToneOf, type ButtonSurface } from './pillTone.js';
import { BUTTON_PILL_LAYOUT, buttonSurfacePaint } from './surfacePaint.native.js';
import { ButtonLabel } from './ButtonLabel.native.js';
import { visualHeightOf } from './visualHeight.native.js';

/**
 * Each surface's GLYPH and spinner role: its label's colour, except `quiet`, an `ink` label with an `actionText` glyph
 * (`componentFixes.md` §1), the web leaf's `buttonGlyphClass`. A secondary under the `action` glyph tone takes
 * `actionText` instead ({@link glyphRoleOf}). The Button suite holds this table and `ButtonLabel`'s to that rule.
 */
const GLYPH: Readonly<Record<ButtonSurface, Role>> = {
    primary: 'onAction',
    secondary: 'ink',
    ghost: 'actionText',
    quiet: 'actionText',
    soft: 'onActionSoft',
    raised: 'onActionSoft',
    actionSoft: 'onActionSoft',
    onRinging: 'onRingingFill',
    ringingButton: 'onRinging',
    destructiveInline: 'dangerText',
    destructiveConfirm: 'onAction',
};

/**
 * The glyph and spinner role of a button: `actionText` under the `action` glyph tone, else its surface's. The native
 * adapter of the glyph colour: `glyphToneOf` decides when the tone is `action`, the same policy the web leaf reads.
 * Pure.
 */
const glyphRoleOf = (surface: ButtonSurface, props: ButtonProps): Role =>
    glyphToneOf(props) === 'action' ? 'actionText' : GLYPH[surface];

/** Resolve the accessible name: an explicit override, else the string label, else undefined. */
const resolveAccessibilityLabel = (
    accessibilityLabel: string | undefined,
    children: ButtonProps['children'],
): string | undefined => accessibilityLabel ?? (typeof children === 'string' ? children : undefined);

/** The native design-system button — the meaning's glyph + label, one surface per tier and size. */
export const Button: FC<ButtonProps> = (props) => {
    const {
        icon,
        children,
        size = 'md',
        onPress,
        disabled = false,
        busy = false,
        refused = false,
        accessibilityLabel,
        description,
        expanded,
        width = 'auto',
        iconPlacement = 'start',
        focusRequested = false,
        focusId,
        onFocusRequestHandled,
    } = props;
    const { variant, tone: destructiveTone } = surfaceOf(props);
    // The surface the button sits on, stated once by its container (`componentFixes.md` §10): it decides the press fill.
    const containerTone = useSurfaceTone();
    const surface: ButtonSurface =
        variant === 'destructive'
            ? destructiveTone === 'confirm'
                ? 'destructiveConfirm'
                : 'destructiveInline'
            : variant;
    // The tone the pill's label and press are read in (`pillToneOf`, `componentFixes.md` §10c): the container's, except
    // a pill that paints its own paper fill on a surface whose ink is not the page's (the inverse alarm).
    const pillTone = pillToneOf(surface, containerTone);
    const glyphRole = glyphRoleOf(surface, props);
    const theme = useTheme();
    const node = useRef<View>(null);
    useFocusRequest(focusRequested, () => moveScreenReaderFocus(node.current), onFocusRequestHandled);
    const focusHandlers = useFocusTarget(focusId, () => {
        moveScreenReaderFocus(node.current);

        return false;
    });

    // A busy or refused control is also disabled so an in-flight action cannot be double-fired; a disabled `Pressable`
    // keeps screen-reader focus on device, so native needs no web-style focus guard.
    const inactive = disabled || busy || refused;
    // The size the text is drawn at: a phone stops growing it here.
    const height = visualHeightOf(size, Math.min(useTextScale(), FONT_SCALE_CAP));
    const geometry: ViewStyle = {
        minHeight: height,
        borderRadius: height / 2,
        ...(children === null ? { width: height, paddingHorizontal: 0 } : null),
    };

    const glyph: ReactNode =
        busy || (icon !== undefined && icon !== null) ? (
            <View style={styles.glyph} aria-hidden>
                {busy || icon === undefined || icon === null ? (
                    <Spinner color={theme.colors[glyphRole]} scaleWith={{ role: BUTTON_LABEL_ROLE }} />
                ) : (
                    <Icon
                        name={icon}
                        size={BUTTON_GLYPH_SIZE}
                        tone={glyphRole}
                        scaleWith={{ role: BUTTON_LABEL_ROLE }}
                    />
                )}
            </View>
        ) : null;
    const inner: ReactNode = (
        <>
            {iconPlacement === 'start' ? glyph : null}
            {children === null ? null : <ButtonLabel surface={surface}>{children}</ButtonLabel>}
            {iconPlacement === 'end' ? glyph : null}
        </>
    );
    const content: ReactNode = pillTone === containerTone ? inner : <ToneScope tone={pillTone}>{inner}</ToneScope>;

    // ONE flat surface per tier (the owner removed the primary gradient, `modernizeB.md` §3).
    // Kept, so busy or disabled (`opacity`) never moves the glyph and label into it (`nativeFlattenFlips.test.ts`).
    // The pill is a function of the press, so the paint answers the touch even where the scale does not (reduce-motion).
    const pill = (pressed: boolean): ReactNode => (
        <View
            collapsable={false}
            style={[
                styles.base,
                geometry,
                buttonSurfacePaint(theme, surface, containerTone, pressed && !inactive),
                inactive && surface !== 'raised' ? styles.inactive : null,
            ]}
        >
            {content}
        </View>
    );
    // Only the raised tier casts a shadow, which is `Elevated`'s to draw: under the pill, with its shape and fill.
    const lifted = (pressed: boolean): ReactNode =>
        surface === 'raised' ? (
            // A disabled button dims as a whole: the fill under the pill has its colour.
            <Elevated
                // Kept, so the dim never moves the pill into it (`nativeFlattenFlips.test.ts`).
                collapsable={false}
                level="edge"
                borderRadius="$full"
                backgroundColor="$backFill"
                opacity={inactive ? dimmedOpacity : 1}
            >
                {pill(pressed)}
            </Elevated>
        ) : (
            pill(pressed)
        );

    return (
        <PressScale
            ref={node}
            onPress={onPress}
            {...focusHandlers}
            disabled={inactive}
            busy={busy}
            accessibilityRole="button"
            accessibilityLabel={resolveAccessibilityLabel(accessibilityLabel, children)}
            accessibilityHint={description}
            expanded={expanded}
            width={width}
        >
            {/* `sm` draws below the touch floor, so a transparent frame carries the hit area around it. */}
            {({ pressed }) =>
                height < touchFloor() ? (
                    <View style={[styles.hitFrame, { minHeight: touchFloor() }]}>{lifted(pressed)}</View>
                ) : (
                    lifted(pressed)
                )
            }
        </PressScale>
    );
};

const styles = StyleSheet.create({
    base: BUTTON_PILL_LAYOUT,
    hitFrame: { justifyContent: 'center' },
    glyph: { flexShrink: 0 },
    inactive: { opacity: dimmedOpacity },
});
