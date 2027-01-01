/**
 * @module home/ResumeCardName — the card's name and step.
 *
 * @pattern Compound Component — its parts nest as plain children
 */
import { RouteAction } from '@commise/ui/route-link';
import type { FC } from 'react';

import { STRETCH, NAME, STEP } from './resumeCardClasses.js';
import type { ResumeNavigation } from './resumeCardClasses.js';

/**
 * The card's name and step; the name goes to the recipe and covers the card.
 *
 * @componentKind orchestration
 */
export const ResumeCardName: FC<ResumeNavigation & { readonly name: string; readonly step: string }> = ({
    name,
    step,
    href,
    onPress,
}) => (
    <div className="mx-[10px] mt-3">
        <h3 className={NAME}>
            <RouteAction
                onPress={onPress}
                {...(href === undefined ? {} : { href })}
                className={`text-start ${STRETCH}`}
            >
                {name}
            </RouteAction>
        </h3>
        <p className={STEP}>{step}</p>
    </div>
);
