/**
 * @module @commise/ui/button — platform-neutral barrel for the design-system Button. The component
 * specifier resolves to its web (`Button.tsx`) or native (`Button.native.tsx`) leaf at bundle time; the
 * prop/variant contract is platform-agnostic. Consumed as `@commise/ui/button`.
 */
export { Button } from './Button.js';
export { BUSY_CONTROL_CLASS, busyControlProps, refusedPressProps } from './busyControlProps.js';
export type {
    BusyControlOptions,
    BusyControlProps,
    RefusedPressOptions,
    RefusedPressProps,
} from './busyControlProps.js';
export { buttonSurfaceClass, GHOST_EDGE_CLASS, SNUG_LARGE_HEIGHT_CLASS } from './surfaceClass.js';
export { BUTTON_VISUAL_HEIGHT } from './props.js';
export type { ButtonProps, ButtonSize, ButtonVariant } from './props.js';
export { snugButtonHeight, snugButtonWidth } from './snugSize.js';
export { BUTTON_GLYPH_SIZE, BUTTON_LABEL_ROLE } from './props.js';
