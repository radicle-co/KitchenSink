import type { FC } from 'react';

import type { TimerTrayProps } from './sectionProps.js';

/**
 * The open section: its heading and its rows, one under the other.
 *
 * @componentKind render
 */
export const TimerTray: FC<TimerTrayProps> = ({ children }) => <div className="flex min-h-0 flex-col">{children}</div>;
