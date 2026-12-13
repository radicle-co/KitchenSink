/**
 * @module @commise/ui/button — the height a medium native `Button` has at a text scale, so a region that must hold one
 * button reads the Button's own geometry and not a number of its own: the label draws as `BUTTON_LABEL_ROLE` at the
 * scale the type system grows it to, between two `BUTTON_PILL_PADDING_VERTICAL` paddings, and never below the touch
 * floor. Exported from the native-only `@commise/ui/layout` barrel, not from `button/index.ts` (web imports that).
 */
import { scaledLeading } from '../text/scaledType.js';
import { touchFloor } from '../layout/touchFloor.native.js';
import { BUTTON_LABEL_ROLE } from './props.js';
import { BUTTON_PILL_PADDING_VERTICAL } from './surfacePaint.native.js';

/**
 * The height of a medium Button's pill at a text scale.
 *
 * @param fontScale - The system text scale.
 * @returns The touch floor, or two paddings plus one scaled label line when that is taller.
 * @sideEffect Reads the platform, through {@link touchFloor}.
 */
export function mediumButtonHeight(fontScale: number): number {
    return Math.max(touchFloor(), 2 * BUTTON_PILL_PADDING_VERTICAL + scaledLeading(BUTTON_LABEL_ROLE, fontScale));
}
