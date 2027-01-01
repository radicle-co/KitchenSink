'use client';

/**
 * @module @commise/ui/button — the web design-system {@link Button}.
 *
 * A render, labelled action control: the Registry glyph for its meaning beside its label, on the surface its
 * tier and size select (`buttonSurfaceClass`, `docs/design/uiOverhaul/buildSpec.md` §1.10). Consumes the shared
 * {@link ButtonProps} contract; the native leaf (`Button.native.tsx`) mirrors it.
 *
 * The glyph is drawn at the inline size in `currentColor`, inside an `aria-hidden` slot: the visible label
 * (`children`) owns the accessible name. The slot takes the label's colour unless `buttonGlyphClass` parts the two
 * (quiet, or a secondary under the `action` glyph tone). A ghost or quiet button may have no
 * glyph; then the slot exists only while busy, to hold the spinner.
 *
 * Two behaviours are shared with the native leaf but expressed in the web idiom:
 *  - **Touch target** — the 44 px floor holds at every width and for every pointer (owner ruling B1; the geometry
 *    is `surfaceClass.ts`).
 *  - **Busy** — the `busy` prop swaps the icon slot for a real spinner in place (no layout shift) and
 *    marks the control unavailable without disabling it natively (see `busyControlProps`); and the whole
 *    button is wrapped in {@link PressScale} for a motion-safe press-scale, which a busy button does not play.
 *
 * `'use client'`: the focus request is an effect, and feature leaves that render this button are reachable from App
 * Router server pages through their package's index (caught by `next build`, not by typecheck).
 *
 * @pattern Discriminated union (`ButtonProps`, illegal tier/glyph/tone combinations unrepresentable) rendered
 *     through the `buttonSurfaceClass` style recipe, composed with the `PressScale` Decorator.
 * @pattern Adapter over the DOM focus API — a level-triggered focus request, acknowledged once taken, whether a host
 *     raises it (`focusRequested`) or the screen's focus-request store does (`focusId`, through `useFocusTarget`). It
 *     is the one reason this leaf holds a ref: `.focus()` has no declarative form.
 */
import { useId, useRef, type FC } from 'react';

import { useFocusRequest } from '../focusRequest/useFocusRequest.js';
import { useFocusTarget } from '../focusRequest/useFocusTarget.js';
import { Icon } from '../icon/Icon.js';
import { PressScale } from '../pressScale/index.js';
import { Spinner } from '../spinner/Spinner.js';
import { busyControlProps } from './busyControlProps.js';
import { BUTTON_GLYPH_SIZE, BUTTON_LABEL_ROLE, glyphToneOf, surfaceOf, type ButtonProps } from './props.js';
import { buttonGlyphClass, buttonSquareClass, buttonSurfaceClass } from './surfaceClass.js';

/**
 * The Commise design-system button — the meaning's glyph + label, one surface per tier and size.
 *
 * @componentKind render
 */
export const Button: FC<ButtonProps> = (props) => {
    const {
        icon,
        children,
        size = 'md',
        onPress,
        type = 'button',
        disabled = false,
        busy = false,
        refused = false,
        accessibilityLabel,
        description,
        expanded,
        width = 'auto',
        iconPlacement = 'start',
        focusRequested = false,
        onFocusRequestHandled,
        focusId,
    } = props;
    const { variant, tone } = surfaceOf(props);
    const drawn =
        variant === 'destructive' ? buttonSurfaceClass(variant, { size, tone }) : buttonSurfaceClass(variant, { size });
    const surface = children === null ? `${drawn} ${buttonSquareClass(size)}` : drawn;
    const node = useRef<HTMLButtonElement>(null);
    const descriptionId = useId();
    useFocusRequest(focusRequested, () => node.current?.focus(), onFocusRequestHandled);
    const focusHandlers = useFocusTarget(focusId, () => {
        node.current?.focus();

        return document.activeElement === node.current;
    });

    const glyphClass = buttonGlyphClass(variant, glyphToneOf(props));
    const glyph =
        busy || (icon !== undefined && icon !== null) ? (
            <span aria-hidden="true" className={`inline-flex shrink-0 items-center ${glyphClass}`.trimEnd()}>
                {busy || icon === undefined || icon === null ? (
                    <Spinner className="animate-spin" scaleWith={{ role: BUTTON_LABEL_ROLE }} />
                ) : (
                    <Icon name={icon} size={BUTTON_GLYPH_SIZE} scaleWith={{ role: BUTTON_LABEL_ROLE }} />
                )}
            </span>
        ) : null;

    return (
        <>
            <PressScale width={width}>
                <button
                    ref={node}
                    type={type}
                    // ⛔ BUSY IS NOT NATIVE `disabled` — the control that goes busy is the one just pressed, and a browser
                    // drops focus from a disabled control. The rule, and why the click is cancelled, is `busyControlProps`'s.
                    {...busyControlProps({ busy, refused, blocked: disabled, onClick: () => onPress?.() })}
                    {...focusHandlers}
                    aria-label={accessibilityLabel}
                    aria-expanded={expanded}
                    aria-describedby={description === undefined ? undefined : descriptionId}
                    // `fill`: the wrapper stretches, so the button takes its whole width; `justify-center` centres the label.
                    className={width === 'fill' ? `${surface} w-full` : surface}
                >
                    {iconPlacement === 'start' ? glyph : null}
                    {children === null ? null : <span>{children}</span>}
                    {iconPlacement === 'end' ? glyph : null}
                </button>
            </PressScale>
            {/* Beside the button, not inside it: inside, the reason would join the accessible name. Hidden from browse
                mode (a description is still read through `aria-describedby`), so a caller that also shows the reason
                does not have it read twice. */}
            {description === undefined ? null : (
                <span id={descriptionId} aria-hidden="true" className="sr-only">
                    {description}
                </span>
            )}
        </>
    );
};
