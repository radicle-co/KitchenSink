/**
 * @module @commise/ui/motion — the one reduced-motion rule for a programmatic scroll (web).
 */

/**
 * The scroll behaviour for a programmatic move.
 *
 * @returns `'auto'` under `prefers-reduced-motion: reduce`, else `'smooth'`.
 * @sideEffect Reads the `prefers-reduced-motion` media query.
 */
export function scrollBehaviorOf(): ScrollBehavior {
    // A browser without `matchMedia` reports no preference, so the move keeps the default motion.
    return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'auto'
        : 'smooth';
}
