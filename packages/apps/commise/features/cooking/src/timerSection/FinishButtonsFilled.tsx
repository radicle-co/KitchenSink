import { Button } from '@commise/ui/button';
import type { FC } from 'react';

import type { FinishButtonsProps } from './sectionProps.js';

/**
 * Back, stop and keep where they need more than one row: each row is filled (D219).
 *
 * @componentKind render
 */
export const FinishButtonsFilled: FC<FinishButtonsProps> = ({ back, stop, keep }) => (
    <div className="flex flex-col gap-[8px]">
        <div data-testid="finish-back" className="flex flex-col">
            <Button icon={back.icon} variant="raised" size="lgSnug" width="fill" onPress={back.onPress}>
                {back.label}
            </Button>
        </div>
        <div data-testid="finish-answers" className="flex flex-wrap gap-[8px]">
            <div data-testid="finish-share" className="flex grow flex-col">
                <Button variant="raised" size="lgSnug" width="fill" onPress={stop.onPress}>
                    {stop.label}
                </Button>
            </div>
            <div data-testid="finish-share" className="flex grow flex-col">
                <Button size="lgSnug" width="fill" icon={null} onPress={keep.onPress}>
                    {keep.label}
                </Button>
            </div>
        </div>
    </div>
);
