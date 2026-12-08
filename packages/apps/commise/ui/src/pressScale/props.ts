/**
 * @module @commise/ui/press-scale — shared, platform-neutral prop contract for the design-system
 * `PressScale` press-feedback primitive.
 *
 * `PressScale` gives a control a tactile "shrink while held" scale, respecting the OS reduce-motion
 * preference. The two leaves reach that behaviour differently — and this asymmetry is intrinsic, not an
 * oversight:
 *  - **native** (`PressScale.native.tsx`) OWNS the interaction: it renders the `Pressable` and animates a
 *    `transform` scale from its `pressed` state, so it consumes {@link PressScaleProps.onPress},
 *    {@link PressScaleProps.disabled}, {@link PressScaleProps.busy} and the `accessibility*` props.
 *  - **web** (`PressScale.tsx`) is PRESENTATIONAL: it wraps its child in a span carrying a
 *    `motion-safe:not-has-aria-disabled:active:scale-[0.98]` utility. CSS puts an activated element's
 *    ANCESTORS into `:active`, so the wrapped interactive child (e.g. a `<button>`) drives the scale while
 *    itself owning press semantics and accessibility; an `aria-disabled` child plays no scale. The interaction/accessibility props are therefore ignored on web —
 *    wire them on the child you wrap.
 *
 * Callers get one import and one mental model ("wrap the thing that should scale on press"); each leaf
 * honours it in the only way its platform allows.
 */
import type { ReactNode, Ref } from 'react';
import type { View } from 'react-native';

/** The accessibility roles a native `PressScale` may expose on its `Pressable` (native-only). */
export type PressScaleRole = 'button' | 'link' | 'switch' | 'checkbox' | 'none';

/**
 * How the control sizes across its parent (R9, `docs/design/rowEditorOpenDecisions.md`). `auto` leaves it to the
 * parent. `fill` stretches it across a column, a centring column too; in a row it keeps its content width. The parent's
 * direction decides, so there is no breakpoint here.
 */
export type PressScaleWidth = 'auto' | 'fill';

/** What a function child is told about the press. */
export interface PressScaleState {
    /** Whether a press is in progress. */
    readonly pressed: boolean;
}

/** The cross-platform contract shared by the web and native `PressScale` leaves. */
export interface PressScaleProps {
    /**
     * The content that scales on press (native) / the interactive child that drives the scale (web). Native may also be
     * given a function of the press state, for a control that paints its own pressed look; web press state is CSS, so
     * the web leaf calls such a function with `pressed: false`.
     */
    readonly children: ReactNode | ((state: PressScaleState) => ReactNode);
    /**
     * Press handler. Consumed by the NATIVE leaf, which owns the `Pressable`. On WEB the wrapped child owns
     * the press, so this is ignored there — attach your handler to the child.
     */
    readonly onPress?: () => void;
    /** Disables the press feedback (both) and the underlying `Pressable` (native). Defaults to `false`. */
    readonly disabled?: boolean;
    /** Exposes an in-flight state to assistive tech on the native `Pressable`. Native-only. */
    readonly busy?: boolean;
    /** Accessible name for the native `Pressable`. Native-only (the web child owns its own name). */
    readonly accessibilityLabel?: string;
    /** The description a screen reader reads after the name (`accessibilityHint`). Native-only (the web child owns its own). */
    readonly accessibilityHint?: string;
    /** Accessibility role for the native `Pressable`. Defaults to `button`. Native-only. */
    readonly accessibilityRole?: PressScaleRole;
    /**
     * The on/off state of a `switch` or a `checkbox`. Stated only with one of those roles; leave it undefined for any
     * other role, because an absent state is a different statement from `false`. Native-only (the web child carries its
     * own `aria-checked`).
     */
    readonly checked?: boolean;
    /**
     * A handle on the native `Pressable` (React 19's plain `ref` prop) — for moving SCREEN-READER focus onto the
     * control, which has no declarative form. Native-only: on web, ref the child you wrap.
     */
    readonly ref?: Ref<View>;
    /**
     * Disclosure state for a control that opens and closes something. `false` means COLLAPSED; leave it
     * undefined when the control is not a disclosure, because an absent state is a different statement.
     * Native-only (the web child carries its own `aria-expanded`).
     */
    readonly expanded?: boolean;
    /**
     * Sizing across the parent. Defaults to `auto`. Both leaves honour it: web on the wrapping span (a `fill` child
     * must also take the span's full width, as `Button` does), native on the `Pressable`.
     */
    readonly width?: PressScaleWidth;
    /** Keyboard or D-pad focus reached the control. Native-only: on web, put the handler on the child you wrap. */
    readonly onFocus?: () => void;
    /** Keyboard or D-pad focus left the control. Native-only. */
    readonly onBlur?: () => void;
}
