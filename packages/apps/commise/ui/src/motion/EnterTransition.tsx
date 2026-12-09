/**
 * @module @commise/ui/motion — the web design-system {@link EnterTransition} primitive.
 *
 * A render wrapper: it renders a block carrying the design-system section-enter utility (the same
 * rise + fade the Home gradient hero uses), optionally delayed so a run of sections staggers in.
 *
 * Two deliberate properties:
 *  - **No JavaScript in the gesture.** The keyframe is pure CSS, so the content is visible in the server
 *    render and never depends on hydration — a mount-toggle implementation would hide the section until JS
 *    landed, which is a worse failure than having no animation.
 *  - **The gate, not an override.** The animation utility sits behind `motion-safe:`, so under
 *    `prefers-reduced-motion: reduce` no animation (and therefore no hidden from-state) is emitted at all.
 *
 * @pattern Decorator over a CSS keyframe — it adds the section-enter gesture to whatever it wraps and nothing else,
 *     so every consuming leaf stays a pure `props → JSX` surface.
 */
import type { FC } from 'react';

import { enterTransitionClassName } from './enterMotion.js';
import type { EnterTransitionProps } from './props.js';

export { enterTransitionClassName };

/**
 * The Commise enter-transition wrapper — a section that rises + fades in when motion is safe.
 *
 * @componentKind render
 */
export const EnterTransition: FC<EnterTransitionProps> = ({ children, delayMs = 0, className }) => (
    <div
        className={className === undefined ? enterTransitionClassName : `${enterTransitionClassName} ${className}`}
        // The stagger is per-instance data, not a design token, so it is an inline custom delay rather than
        // one arbitrary-value utility class per rail.
        style={delayMs === 0 ? undefined : { animationDelay: `${delayMs}ms` }}
    >
        {children}
    </div>
);
