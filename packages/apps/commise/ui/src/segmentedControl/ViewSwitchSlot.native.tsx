/**
 * @module @commise/ui/segmented-control/view-switch-slot — the one home of an icon-only view switch's native width
 * (112, because icon segments grow to fill their track and a row gives them no bound) and its auto start margin, so it
 * takes the end of the free space in its parent. Native only, so it is a subpath and not part of the shared
 * `index.ts`. Styled with Tamagui only (ADR-0080). Presentational: a styled view, no data and no effect.
 *
 * @pattern Variant of the Tamagui `View` — the single home of the view switch's width and end margin
 */
import { styled, View } from 'tamagui';

/** The one home of the view switch's width. A Tamagui view, so the callers set no React Native style. */
export const ViewSwitchSlot = styled(View, {
    name: 'ViewSwitchSlot',
    width: 112,
    marginStart: 'auto',
});
