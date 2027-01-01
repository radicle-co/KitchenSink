import { Surface } from '@commise/ui/surface-tone';
import type { FC } from 'react';

import { RingingBell } from './RingingBell.js';
import type { DoneTrayRowProps } from './sectionProps.js';

const NAME = { bodyStrong: 'text-body-strong', cardTitle: 'text-card-title' } as const;

/**
 * The row of a timer that is done, on the amber: the bell and who it is, then its buttons and the step's words as
 * children of one wrapping row.
 *
 * @pattern Composite — nests the bell, and the row's buttons and words, on the amber
 * @componentKind orchestration
 */
export const DoneTrayRow: FC<DoneTrayRowProps> = ({ name, nameRole, line, spoken, children }) => (
    <Surface tone="ringing">
        <div className="flex flex-wrap items-center gap-x-[12px]">
            <RingingBell />
            <div role="group" aria-label={spoken} className="flex min-w-0 flex-1 flex-col">
                <span className={`break-words ${NAME[nameRole]}`}>{name}</span>
                {line === undefined ? null : <span className="break-words text-meta">{line}</span>}
            </div>
            {children}
        </div>
    </Surface>
);
