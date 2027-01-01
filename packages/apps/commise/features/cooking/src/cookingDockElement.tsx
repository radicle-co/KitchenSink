/**
 * @module cookingDockElement — the dock of a cooking session, on both platforms: the timer section, and the buttons or
 * the Finish question.
 *
 * @pattern Factory — one choice over the arrangement; a function and not a component, so a step and Done share the tree
 *   and Finish does not mount the section anew
 */
import type { ReactElement, ReactNode } from 'react';

import { CookingDockActions } from './page/CookingDockActions.js';
import { CookingDockFoot } from './page/CookingDockFoot.js';
import { CookingDockSection } from './page/CookingDockSection.js';
import { DockBody } from './page/DockBody.js';
import { dockArrangement } from './page/dockArrangement.js';
import { DockOpenFoot } from './page/DockOpenFoot.js';
import { DockOpenRow } from './page/DockOpenRow.js';
import { DockOpenSection } from './page/DockOpenSection.js';
import { DockOpenStack } from './page/DockOpenStack.js';
import { DockSurface } from './page/DockSurface.js';
import type { CookingDockActionsProps } from './page/dockProps.js';
import { pageLayout, SIDEWAYS_DOCK_PX } from './page/pageLayout.js';
import { FinishBack } from './timerSection/FinishBack.js';
import { FinishButtonsFilled } from './timerSection/FinishButtonsFilled.js';
import { FinishButtonsRow } from './timerSection/FinishButtonsRow.js';
import { FinishChoice } from './timerSection/FinishChoice.js';
import { questionFormOf } from './timerSection/openLayout.js';
import { timerSectionElement, trayHeadingElement } from './timerSection/timerSectionElement.js';
import type { CookingSectionScreen } from './useCookingSectionScreen.js';

/**
 * The dock.
 *
 * @param screen - The section's wiring.
 * @param done - Done's two buttons, once every step is done.
 * @returns The dock. Pure.
 */
export function cookingDockElement(
    {
        section,
        space,
        layout,
        actions,
        question,
    }: Pick<CookingSectionScreen, 'section' | 'space' | 'layout' | 'actions' | 'question'>,
    done: CookingDockActionsProps | undefined,
): ReactElement {
    const headingBeside = layout?.heading === 'withActions';
    const arrangement = dockArrangement(space.room, section.view, headingBeside);
    const { dockIsOneRow, openSectionWidth } = pageLayout(space.room);
    // Beside the section or its bar the buttons are sure of their narrowest width only.
    const questionWidth = dockIsOneRow ? Math.min(openSectionWidth, SIDEWAYS_DOCK_PX) : openSectionWidth;
    const form = space.question === undefined ? 'row' : questionFormOf(space.question, questionWidth, space.room.scale);
    const Answers = form === 'filled' ? FinishButtonsFilled : FinishButtonsRow;
    const buttons =
        question === undefined ? (
            <CookingDockActions {...(done ?? actions)} />
        ) : (
            <FinishBack onBack={question.back.onPress}>
                <FinishChoice words={question.words}>
                    <Answers
                        {...question}
                        back={form === 'rowWithArrow' ? { ...question.back, icon: 'chevronLeft' } : question.back}
                    />
                </FinishChoice>
            </FinishBack>
        );
    const timers = timerSectionElement(section, space);
    const bodies: Record<typeof arrangement.body, () => ReactNode> = {
        openRow: () => (
            <DockOpenRow>
                <DockOpenSection width={arrangement.sectionWidth}>{timers}</DockOpenSection>
                <DockOpenFoot>{buttons}</DockOpenFoot>
            </DockOpenRow>
        ),
        openStack: () => (
            <>
                <CookingDockSection>{timers}</CookingDockSection>
                <DockOpenStack top={arrangement.footTop}>
                    {trayHeadingElement(section, space)}
                    {buttons}
                </DockOpenStack>
            </>
        ),
        body: () => (
            <DockBody>
                {/* No empty box: in one row it would still take the gap. */}
                {timers !== null && <CookingDockSection>{timers}</CookingDockSection>}
                <CookingDockFoot top={arrangement.footTop}>{buttons}</CookingDockFoot>
            </DockBody>
        ),
    };

    return (
        <DockSurface
            ground={arrangement.ground}
            // The end page is calm to both edges (D202).
            beyond={done === undefined ? 'readingGround' : 'paperCalm'}
            maxHeight={layout?.maxHeight}
        >
            {bodies[arrangement.body]()}
        </DockSurface>
    );
}
