/**
 * @module home/ResumeCardPendingName — the name's place while the recipe is read.
 *
 * @pattern Compound Component — its parts nest as plain children
 */
import { RouteAction } from '@commise/ui/route-link';
import type { FC } from 'react';

import { STRETCH, STEP } from './resumeCardClasses.js';
import type { ResumeNavigation } from './resumeCardClasses.js';

/**
 * The name's place while the recipe is read.
 *
 * @componentKind orchestration
 */
export const ResumeCardPendingName: FC<ResumeNavigation & { readonly label: string; readonly step: string }> = ({
    label,
    step,
    href,
    onPress,
}) => (
    <div className="mx-[10px] mt-3">
        <h3 className="min-h-6">
            <RouteAction
                label={label}
                onPress={onPress}
                {...(href === undefined ? {} : { href })}
                className={`block w-full ${STRETCH}`}
            >
                <span aria-hidden="true" className="block h-6 w-44 max-w-full rounded-lg bg-surface-muted" />
            </RouteAction>
        </h3>
        <p className={STEP}>{step}</p>
    </div>
);
