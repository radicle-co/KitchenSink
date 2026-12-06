/**
 * @module @commise/ui/segmented-control/view-switch-slot — where an icon-only view switch sits in a result bar on
 * native: a fixed 112 wide (icon segments grow to fill their track, and a row gives them no bound) and at the END of
 * its line (`marginStart: 'auto'`), so a switch that wraps at large text lands where it sits at default size, as web's
 * `ms-auto` does (#588). Native only, so it is a subpath and not part of the shared `index.ts`. Styled with Tamagui
 * only (ADR-0080).
 */
import { styled, View } from 'tamagui';

/** The one home of the view switch's width. A Tamagui view, so the callers set no React Native style. */
export const ViewSwitchSlot = styled(View, {
    name: 'ViewSwitchSlot',
    width: 112,
    marginStart: 'auto',
});
