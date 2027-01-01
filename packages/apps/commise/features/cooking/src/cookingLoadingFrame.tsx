'use client';

/**
 * @module cookingLoadingFrame — the loading frame of cooking mode, drawn while the recipe is read and while the kept
 * session answers the start.
 */
import { ScrollerArea } from '@commise/ui/fading-scroller';

import { exitOf } from './cookingCopy.js';
import { CookingLoading } from './CookingLoading.js';
import type { LoadingPhase } from './loadingPhase.js';
import type { CookingMessages } from './messages.js';
import { CookingBody } from './page/CookingBody.js';
import { CookingDock } from './page/CookingDock.js';
import { CookingDockActions } from './page/CookingDockActions.js';
import { CookingEndReading } from './page/CookingEndReading.js';
import { CookingHeading } from './page/CookingHeading.js';
import { CookingPage } from './page/CookingPage.js';
import { StepRule } from './page/StepRule.js';

/** The disabled pair's handler while loading: a disabled control is never pressed. */
const noop = (): void => undefined;

/** What {@link loadingFrame} draws from. */
interface LoadingFrameInput {
    readonly copy: CookingMessages;
    readonly phase: Exclude<LoadingPhase, 'slow'>;
    readonly onLeave: () => void;
}

/** The loading frame: Exit live, Back and Next drawn and disabled, the skeleton in the body. Pure. */
export const loadingFrame = ({ copy, phase, onLeave }: LoadingFrameInput) => (
    <CookingPage busy>
        <CookingHeading exit={exitOf(copy.top, onLeave)} place={[copy.loading.place]} />
        <CookingBody>
            <CookingEndReading label={copy.loading.label}>
                <ScrollerArea ground="readingGround">
                    <CookingLoading phase={phase} label={copy.loading.label} />
                    <StepRule />
                </ScrollerArea>
                <ScrollerArea ground="paperCalm">{null}</ScrollerArea>
            </CookingEndReading>
        </CookingBody>
        <CookingDock ground="paperRaised" beyond="paperCalm">
            <CookingDockActions
                disabled
                quiet={{ label: copy.nav.back, icon: 'chevronLeft', onPress: noop }}
                primary={{ label: copy.nav.next, icon: 'chevronRight', onPress: noop }}
            />
        </CookingDock>
    </CookingPage>
);
