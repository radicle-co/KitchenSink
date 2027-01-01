import { Button } from '@commise/ui/button';
import { ScrollerControl } from '@commise/ui/fading-scroller';
import type { FC } from 'react';

import type { StartButtonProps } from './sectionProps.js';

/**
 * Start the step's timer: the width of the step's text column, at most 360.
 *
 * @pattern Composite — nests the Start button and its refusal
 * @componentKind orchestration
 */
export const StartButton: FC<StartButtonProps> = ({ label, icon, refusal, onPress }) => (
    <div className="flex w-full max-w-[360px] flex-col gap-[8px]">
        <ScrollerControl>
            <div className="flex flex-col">
                <Button variant="actionSoft" size="lgSnug" icon={icon} onPress={onPress}>
                    {label}
                </Button>
            </div>
        </ScrollerControl>
        {refusal === undefined ? null : (
            <p role="alert" className="text-meta text-ink">
                {refusal}
            </p>
        )}
    </div>
);
