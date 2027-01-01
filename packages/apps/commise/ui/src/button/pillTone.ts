/**
 * @module @commise/ui/button — the platform-neutral fact of which tone of fill each Button surface paints for itself, and
 * the tone its label and press are read in on a given surface. Web (`surfaceClass.ts`) and native (`surfacePaint.native.ts`)
 * both read it, so the two cannot disagree about which pills press to the paper wash (`componentFixes.md` §10c).
 *
 * @pattern Policy — pure decisions of which tone a pill is read in
 */
import { pressToneOf, type SurfaceTone } from '../surfaceTone/surfaceTone.js';

/** The flat surfaces a Button paints. */
export type ButtonSurface =
    | 'primary'
    | 'secondary'
    | 'ghost'
    | 'quiet'
    | 'soft'
    | 'raised'
    | 'actionSoft'
    | 'onRinging'
    | 'ringingButton'
    | 'destructiveInline'
    | 'destructiveConfirm';

/**
 * The tone of the fill each surface paints for itself, or `null` for a surface that paints none or a fill of its own
 * colour (`primary`, `destructiveConfirm`): the one place a surface says what it is painted on. Only `paper` is a value
 * because the web adapter (`surfaceClass.ts`, `PRESS_FILL_CLASS.paperPointer`) knows only the paper press: a wider fill is
 * a deliberate edit that also adds its press there.
 */
export const SURFACE_FILL_TONE: Readonly<Record<ButtonSurface, 'paper' | null>> = {
    primary: null,
    secondary: 'paper',
    ghost: null,
    quiet: null,
    soft: null,
    raised: null,
    actionSoft: null,
    onRinging: null,
    ringingButton: null,
    destructiveInline: 'paper',
    destructiveConfirm: null,
};

/**
 * The tone a pill's label and press are read in: the container's, except where the pill paints a fill of its own and the
 * container's ink is not that fill's (`pressToneOf`, `componentFixes.md` §10c: today only the inverse surface). Pure.
 *
 * @param surface - The surface the Button paints.
 * @param container - The surface the Button sits on.
 */
export function pillToneOf(surface: ButtonSurface, container: SurfaceTone): SurfaceTone {
    const fill = SURFACE_FILL_TONE[surface];

    return fill === null ? container : pressToneOf(container, fill);
}
