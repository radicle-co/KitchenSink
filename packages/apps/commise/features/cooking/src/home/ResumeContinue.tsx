/**
 * @module home/ResumeContinue — the card's Continue button.
 *
 * @pattern Compound Component — one part of the Home card, nested by its orchestrator
 */
import { buttonSurfaceClass } from '@commise/ui/button';
import { Icon } from '@commise/ui/icon';
import { RouteAction } from '@commise/ui/route-link';
import type { FC } from 'react';

import type { ResumeNavigation } from './resumeCardProps.js';

/**
 * "Continue cooking", or "Continue" on a card too narrow for it. The hidden words are hidden from a screen reader too,
 * and the accessible name is the host's.
 *
 * @componentKind orchestration
 */
export const ResumeContinue: FC<
    ResumeNavigation & { readonly accessibilityLabel: string; readonly full: string; readonly short: string }
> = ({ accessibilityLabel, full, short, href, onPress }) => (
    <RouteAction
        label={accessibilityLabel}
        onPress={onPress}
        {...(href === undefined ? {} : { href })}
        className={`${buttonSurfaceClass('primary')} w-full`}
    >
        <span className="@[15rem]:hidden">{short}</span>
        <span className="hidden @[15rem]:inline">{full}</span>
        <span aria-hidden="true" className="hidden @[15rem]:inline-flex">
            <Icon name="chevronRight" size={20} />
        </span>
    </RouteAction>
);
