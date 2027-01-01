import type { FC } from 'react';

import type { PullAreaProps } from './sectionProps.js';
import { useTrayPull } from './useTrayPull.js';

/**
 * An area that a pull up opens.
 *
 * @componentKind orchestration
 */
export const PullArea: FC<PullAreaProps> = ({ onPull, children }) => (
    <div className="touch-none" {...useTrayPull('up', onPull)}>
        {children}
    </div>
);
