/**
 * @module @commise/ui/segmented-control/view-switch-slot — where an icon-only view switch sits in a result bar on
 * native: a fixed 112 wide (icon segments grow to fill their track, and a row gives them no bound) and with an auto
 * start margin, so that where its parent has free space on the line the switch takes the END of it, as web's `ms-auto`
 * does. That holds where the parent fills the line (CollectionMembers' bar). In RecipeListResults the parent group has
 * no grow, so whether a wrapped switch reaches the bar's end is decided on a device by T4, not here (#588).
 * Native only, so it is a subpath and not part of the shared `index.ts`. Styled
 * with Tamagui only (ADR-0080). Presentational: a styled view, no data and no effect.
 *
 * @pattern Decorator — a layout slot around the icon-only view switch, which it passes through untouched
 */
import { styled, View } from 'tamagui';

/** The one home of the view switch's width. A Tamagui view, so the callers set no React Native style. */
export const ViewSwitchSlot = styled(View, {
    name: 'ViewSwitchSlot',
    width: 112,
    marginStart: 'auto',
});
