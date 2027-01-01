import { Button } from '@commise/ui/button';
import type { FC } from 'react';

import { LiveRowLayout } from './LiveRowLayout.js';
import type { LiveTrayRowProps } from './sectionProps.js';

/**
 * The row of a paused timer.
 *
 * @pattern Variant — the paused inks and buttons over `LiveRowLayout`
 * @componentKind orchestration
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
