/**
 * @module @commise/ui/layout — the top inset a PAGE pads: the device's, or none while a notice above the page holds it
 * (`PageTopTakenContext`). Inside a window it is always the device's, because a window starts at the top of the screen.
 * A window's own chrome reads `useSafeAreaInsets` directly.
 */
import { useContext } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { OverlayDepthContext } from '../overlay/overlayDepthContext.js';
import { PageTopTakenContext } from '../syncNotice/pageTopContext.js';

/** @returns The top inset the page pads, in pt. */
export function usePageTopInset(): number {
    const { top } = useSafeAreaInsets();
    const taken = useContext(PageTopTakenContext);
    const inWindow = useContext(OverlayDepthContext) > 0;

    return taken && !inWindow ? 0 : top;
}
