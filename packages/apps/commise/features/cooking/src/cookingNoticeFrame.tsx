'use client';

/**
 * @module cookingNoticeFrame — the full-screen notice of cooking mode: the recipe did not load, is gone, or has no steps.
 */
import { Button } from '@commise/ui/button';
import { ScrollerArea } from '@commise/ui/fading-scroller';

import { exitOf } from './cookingCopy.js';
import type { CookingNotice } from './cookingEntryView.js';
import { CookingStateNotice } from './CookingStateNotice.js';
import type { CookingMessages } from './messages.js';
import { CookingBody } from './page/CookingBody.js';
import { CookingDock } from './page/CookingDock.js';
import { CookingDockActions } from './page/CookingDockActions.js';
import { CookingDockSingle } from './page/CookingDockSingle.js';
import { CookingEndReading } from './page/CookingEndReading.js';
import { CookingHeading } from './page/CookingHeading.js';
import { CookingPage } from './page/CookingPage.js';
import { StepRule } from './page/StepRule.js';

/** The dock's buttons for a notice: the pair, its first action described by the body, or the one way out alone. */
const noticeActions = ({ body, primary, secondary }: CookingNotice) =>
    primary === undefined ? (
        <CookingDockSingle>
            <Button size="lgSnug" width="fill" icon={null} onPress={secondary.onPress}>
                {secondary.label}
            </Button>
        </CookingDockSingle>
    ) : (
        <CookingDockActions
            quiet={secondary}
            primary={body === undefined ? primary : { ...primary, description: body }}
        />
    );

/** A full-screen notice, drawn as the end page (D203): its ways out stand where Back and Next step stand (R33). */
export const noticeFrame = ({ title, body, primary, secondary }: CookingNotice, copy: CookingMessages) => (
    <CookingPage>
        {/* Exit goes where the quiet way out goes: a recipe that is gone has no page to return to. */}
        <CookingHeading exit={exitOf(copy.top, secondary.onPress)} />
        <CookingBody>
            <CookingEndReading label={title}>
                <ScrollerArea ground="readingGround">
                    <CookingStateNotice title={title} {...(body === undefined ? {} : { body })} />
                    <StepRule />
                </ScrollerArea>
                <ScrollerArea ground="paperCalm">{null}</ScrollerArea>
            </CookingEndReading>
        </CookingBody>
        <CookingDock ground="paperRaised" beyond="paperCalm">
            {noticeActions({ title, body, primary, secondary })}
        </CookingDock>
    </CookingPage>
);
