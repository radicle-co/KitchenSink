/**
 * @module @commise/ui/dialog-actions — platform-neutral barrel for the design-system `DialogActions`. The component
 * specifier resolves to its web (`DialogActions.tsx`) or native (`DialogActions.native.tsx`) leaf at bundle time; the
 * prop contract is platform-agnostic. Consumed as `@commise/ui/dialog-actions`.
 */
export { DialogActions } from './DialogActions.js';
export { DialogActionsWidthContext, useDialogActionsWidthMemento } from './dialogActionsWidth.js';
export { dialogActionRowOnlyClass, dialogActionSlotClass } from './dialogActionsClass.js';
export { NATIVE_DIALOG_ACTION_GAP } from './dialogActionsGap.js';
export type { DialogActionsProps, DialogActionsShares, DialogActionsSideBySideFrom } from './props.js';
