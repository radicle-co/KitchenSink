/**
 * @module @commise/ui/sheet — package export for the design-system `Sheet`. The component specifier resolves to its
 * web (`Sheet.tsx`, Radix Dialog) or native (`Sheet.native.tsx`, a bottom-anchored `Modal`) leaf at bundle time; the
 * prop contract is platform-neutral. Consumed as `@commise/ui/sheet`.
 */
export { Sheet } from './Sheet.js';
export type { SheetProps, SheetToolbar } from './props.js';
export { isDismissingSwipe, isDownwardDrag } from './swipeDismiss.js';
