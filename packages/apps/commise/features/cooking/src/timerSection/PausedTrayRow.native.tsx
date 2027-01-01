import { Button } from '@commise/ui/button';
import type { FC } from 'react';

import { LiveRowLayout } from './LiveRowLayout.native.js';
import type { LiveTrayRowProps } from './sectionProps.js';

/**
 * The row of a paused timer.
 *
 * @componentKind render
 */
export const PausedTrayRow: FC<LiveTrayRowProps> = ({ toggle, cancel, ...row }) => (
    <LiveRowLayout {...row} fill="lineControl" timeInk="inkSoft">
        <Button variant="soft" size="mdSnug" icon="play" {...toggle}>
            {null}
        </Button>
        <Button variant="soft" size="mdSnug" icon="x" {...cancel}>
            {null}
        </Button>
    </LiveRowLayout>
);
