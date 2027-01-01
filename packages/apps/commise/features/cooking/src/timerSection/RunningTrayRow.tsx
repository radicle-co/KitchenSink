import { Button } from '@commise/ui/button';
import type { FC } from 'react';

import { LiveRowLayout } from './LiveRowLayout.js';
import type { LiveTrayRowProps } from './sectionProps.js';

/**
 * The row of a running timer.
 *
 * @pattern Variant — the running inks and buttons over `LiveRowLayout`
 * @componentKind orchestration
 */
export const RunningTrayRow: FC<LiveTrayRowProps> = ({ toggle, cancel, ...row }) => (
    <LiveRowLayout {...row} fill="progressFill" timeInk="ink">
        <Button variant="soft" size="mdSnug" icon="pause" {...toggle}>
            {null}
        </Button>
        <Button variant="soft" size="mdSnug" icon="x" {...cancel}>
            {null}
        </Button>
    </LiveRowLayout>
);
