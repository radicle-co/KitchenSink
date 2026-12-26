/**
 * @module @commise/ui/layout — package export for the layout rules a screen frame or a sheet keys on
 * (`docs/design/compactHeightLayout.md`): compact height, the pinned-footer limit and media heights, as pure rules, and
 * the native hooks that read the window, the keyboard and layout events for them, and the frame a pinned-footer frame's
 * scroll region sits in. The hooks are native only, so this
 * export names their `.native.js` files explicitly (the `@commise/ui/screen-reader-focus` precedent); no web app
 * imports it. The web `Sheet` reads its own web measurement hook from inside the package.
 */
export { BottomChromeFrame, useBottomEdge, type BottomChromeFrameProps } from './BottomChromeFrame.native.js';
export { BottomEdgeProvider } from './BottomEdgeProvider.native.js';
export { COMPACT_HEIGHT_BELOW_DP, isCompactHeight, isFrameCollapsed } from './compactHeight.js';
export { MEDIA_MAX_WINDOW_FRACTION, carouselBox, mediaBoxHeight, type MediaBox } from './mediaBox.js';
export { isFooterUnpinned, type PinnedFooterMeasure } from './pinnedFooter.js';
export { PinnedFooterScrollRegion } from './PinnedFooterScrollRegion.native.js';
export { isAlarmShort, isAlarmTwoColumn } from './alarmTwoColumn.js';
export { largePrimaryButtonHeight } from '../button/largePrimaryButtonHeight.native.js';
export { mediumSecondaryButtonHeight } from '../button/mediumSecondaryButtonHeight.native.js';
export { NATIVE_DIALOG_ACTION_GAP } from '../dialogActions/dialogActionsGap.js';
export { isSideBySide } from '../dialogActions/isSideBySide.js';
export { touchFloor } from './touchFloor.native.js';
export { useCompactHeight } from './useCompactHeight.native.js';
export { useContainerClass } from './useContainerClass.native.js';
export { useFrameCollapsed } from './useFrameCollapsed.native.js';
export { useKeyboardHidden } from './useKeyboardHidden.native.js';
export { useKeyboardShown } from './useKeyboardShown.native.js';
export { usePinnedFooter, type PinnedFooter } from './usePinnedFooter.native.js';
