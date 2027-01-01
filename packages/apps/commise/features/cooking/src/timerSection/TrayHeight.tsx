import type { FC } from 'react';

import type { TrayHeightProps } from './sectionProps.js';

/**
 * The height of the open section's rows.
 *
 * @componentKind render
 */
export const TrayHeight: FC<TrayHeightProps> = ({ maxHeight, children }) => (
    <div className="flex min-h-0 flex-col" style={{ maxHeight }}>
        {children}
    </div>
);
