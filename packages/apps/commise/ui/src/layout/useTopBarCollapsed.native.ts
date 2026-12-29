/**
 * @module @commise/ui/layout — whether a screen's top bar steps aside for the keyboard, now
 * (`docs/design/compactHeightLayout.md` §5.6).
 *
 * A top bar holds the way out. Android always has Back, which closes the keyboard and brings the bar back. The iPhone has
 * no such way on a field that keeps its keyboard, so its bar stays.
 *
 * @pattern Adapter over the frame-collapse reading and the platform; a Specification, kept current.
 */
import { Platform } from 'react-native';

import { useFrameCollapsed } from './useFrameCollapsed.native.js';

/**
 * Whether the top bar is put away.
 *
 * @returns `true` on Android while the window is compact in height AND an on-screen keyboard is open.
 */
export function useTopBarCollapsed(): boolean {
    const collapsed = useFrameCollapsed();

    return collapsed && Platform.OS === 'android';
}
