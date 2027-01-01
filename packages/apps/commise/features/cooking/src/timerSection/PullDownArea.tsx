import type { FC } from 'react';

import type { PullAreaProps } from './sectionProps.js';
import { useTrayPull } from './useTrayPull.js';

/**
 * An area that a pull down closes.
 *
 * @pattern Adapter — a pull becomes onPull
 * @componentKind orchestration
 */
export const PullDownArea: FC<PullAreaProps> = ({ onPull, children }) => (
    <div className="touch-none" {...useTrayPull('down', onPull)}>
        {children}
    </div>
);
