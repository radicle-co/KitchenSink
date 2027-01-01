import { Button } from '@commise/ui/button';
import { Surface } from '@commise/ui/surface-tone';
import type { FC } from 'react';

import { RingingBell } from './RingingBell.js';
import type { DoneTrayRowProps } from './sectionProps.js';

/**
 * The row of a timer that is done, on the amber, with the step's words under its name.
 *
 * @componentKind render
 */
export const DoneTrayRow: FC<DoneTrayRowProps> = ({ name, line, spoken, buttons, add, stop, children }) => (
    <Surface tone="ringing">
        <div className="flex flex-col gap-[8px]">
            <div className="flex flex-wrap items-center gap-[8px]">
                <RingingBell />
                <div role="group" aria-label={spoken} className="flex min-w-0 grow flex-col">
                    <span className="break-words text-card-title">{name}</span>
                    <span className="break-words text-meta">{line}</span>
                </div>
                <div className={`flex gap-[8px] ${buttons === 'under' ? 'basis-full ps-[56px]' : ''}`}>
                    <Button
                        variant="ringingButton"
                        size="mdSnug"
                        accessibilityLabel={add.accessibilityLabel}
                        onPress={add.onPress}
                    >
                        {add.label}
                    </Button>
                    <Button
                        variant="onRinging"
                        size="mdSnug"
                        focusId={stop.focusId}
                        accessibilityLabel={stop.accessibilityLabel}
                        onPress={stop.onPress}
                    >
                        {stop.label}
                    </Button>
                </div>
            </div>
            <div className="ps-[56px]">{children}</div>
        </div>
    </Surface>
);
