/**
 * @module @commise/ui/field-reveal — package export for the native field reveal (`docs/design/rowEditorOpenDecisions.md`
 * E1): the context a field requests through, and the host's hook and space; and the scroller's drag broadcast. The hooks
 * and the space are native only, so this export names their `.native.js` files explicitly (the `@commise/ui/layout`
 * precedent); no web app imports it.
 */
export {
    FieldRevealContext,
    withRevealEnd,
    type FieldRevealer,
    type RevealRequest,
    type RevealTarget,
} from './fieldRevealContext.js';
export { spanTarget, type SpanPlace } from './spanReveal.js';
export { useFieldStartReveal } from './useFieldStartReveal.native.js';
export { RevealSpacer, type RevealSpacerProps } from './RevealSpacer.native.js';
export { useRevealEnd } from './useRevealEnd.native.js';
export { useRevealedField, type RevealedFieldProps } from './useRevealedField.native.js';
export { useFieldRevealHost, type FieldRevealHost } from './useFieldRevealHost.native.js';
export { isRevealScroller, revealScrollerOf, type RevealScroller } from './measureField.native.js';
export { ScrollerDragContext, type ScrollerDragSubscribe } from './scrollerDrag.js';
export { useScrollerDragHost, type ScrollerDragHost } from './useScrollerDragHost.native.js';
