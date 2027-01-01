import { Button } from '@commise/ui/button';
import type { FC } from 'react';

import type { FinishButtonsProps } from './sectionProps.js';

/**
 * Back, stop and keep where all three share one row.
 *
 * @componentKind render
 */
export const FinishButtonsRow: FC<FinishButtonsProps> = ({ back, stop, keep }) => (
    <div className="flex flex-wrap gap-[8px]">
        {/* It takes next to nothing of a shared row, and all of its own (D190). */}
        <div data-testid="finish-back" className="flex grow flex-col">
            <Button icon={back.icon} variant="raised" size="lgSnug" onPress={back.onPress}>
                {back.label}
            </Button>
        </div>
        <div data-testid="finish-answers" className="flex grow-[999] flex-wrap justify-end gap-[8px]">
            <Button variant="raised" size="lgSnug" onPress={stop.onPress}>
                {stop.label}
            </Button>
            <Button size="lgSnug" icon={null} onPress={keep.onPress}>
                {keep.label}
            </Button>
        </div>
    </div>
);
