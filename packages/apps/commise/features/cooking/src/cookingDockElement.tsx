/**
 * @module cookingDockElement — the dock of a cooking session, on both platforms: the timer section, and the buttons or
 * the Finish question.
 *
 * @pattern Factory — one choice over the arrangement; a function and not a component, so a step and Done share the tree
 *   and Finish does not mount the section anew
 */
import type { ReactElement } from 'react';

import { CookingDock } from './page/CookingDock.js';
import { CookingDockActions } from './page/CookingDockActions.js';
import { CookingDockFoot } from './page/CookingDockFoot.js';
import { CookingDockSection } from './page/CookingDockSection.js';
import { dockArrangement } from './page/dockArrangement.js';
import type { CookingDockActionsProps } from './page/dockProps.js';
import { FinishBack } from './timerSection/FinishBack.js';
import { FinishQuestion } from './timerSection/FinishQuestion.js';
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
    const { ground, edges, flow, foot } = dockArrangement(space.room, section.view, headingBeside);
    const buttons =
        question === undefined ? (
            <CookingDockActions {...(done ?? actions)} />
        ) : (
            <FinishBack onBack={question.back.onPress}>
                <FinishQuestion {...question} />
            </FinishBack>
        );

    return (
        <CookingDock
            ground={ground}
            // The end page is calm to both edges (D202).
            beyond={done === undefined ? 'readingGround' : 'paperCalm'}
            edges={edges}
            flow={flow}
            maxHeight={layout?.maxHeight}
        >
            <CookingDockSection fill={flow === 'row'}>{timerSectionElement(section, space)}</CookingDockSection>
            {edges === 'padded' ? (
                buttons
            ) : (
                <CookingDockFoot {...foot} flow={headingBeside ? 'row' : 'column'}>
                    {headingBeside ? trayHeadingElement(section, space) : null}
                    {buttons}
                </CookingDockFoot>
            )}
        </CookingDock>
    );
}
