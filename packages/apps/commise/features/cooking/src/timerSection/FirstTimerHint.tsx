import type { FC } from 'react';

import type { TimerWordsProps } from './sectionProps.js';

/**
 * The one hint a cook ever gets about the section.
 *
 * @componentKind render
 */
export const FirstTimerHint: FC<TimerWordsProps> = ({ words }) => <p className="text-meta text-ink-muted">{words}</p>;
