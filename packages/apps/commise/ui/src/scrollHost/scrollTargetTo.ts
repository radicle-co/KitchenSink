/**
 * @module @commise/ui/scroll-host — the one way a native scroller is moved to a y, whichever kind it is.
 *
 * @pattern Adapter over `ScrollView.scrollTo` and a list's `scrollToOffset`
 */
import type { ScrollTarget } from './props.js';

/**
 * Move a scroller.
 *
 * @param target - A `ScrollView`, or a list.
 * @param y - The offset.
 * @param animated - Whether the platform animates the scroll.
 * @sideEffect Scrolls it.
 */
export function scrollTargetTo(target: ScrollTarget, y: number, animated: boolean): void {
    if ('scrollTo' in target) {
        target.scrollTo({ y, animated });
    } else {
        target.scrollToOffset({ offset: y, animated });
    }
}
