import type { FC } from 'react';

import type { TimerWordsProps } from './sectionProps.js';

/**
 * What stands where Start stood: as high as the button, so that nothing moves.
 *
 * @componentKind render
 */
export const StartedLine: FC<TimerWordsProps> = ({ words }) => (
    <p className="flex min-h-[max(52px,1.5rem+16px)] items-center text-card-title text-ink">{words}</p>
);
