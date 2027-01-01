/**
 * @module CookingSessionScreen — the session-level orchestration of native cooking mode: the steps and Done. Mounted by
 * `CookingScreen` only once the recipe has steps to cook. The model is `useCookingSessionScreen`'s, shared with web; this
 * screen nests the page's parts and adds only what is native's own: the step swipe.
 * The read-level states are `CookingScreen`'s, so the read always wins over the session; until the kept
 * session answers, this screen draws the same loading frame.
 *
 * @pattern Composite — the page, its body and its dock are composed here through `children`
 * @pattern Mediator — the session model, the swipe rule and the render components meet here, so no render component knows another
 * @pattern Inversion of Control — the screen provides the focus-request store the dock hook made to its controls, so
 *     the dock and the controls never reach for each other
 */
import { useLocale, useMessages } from '@commise/i18n/react';
import { ScrollerArea, ScrollerControl } from '@commise/ui/fading-scroller';
import { FocusRequestProvider } from '@commise/ui/focus-request';
import { type FC, type ReactNode } from 'react';
import { View } from 'react-native';
import { styled } from 'tamagui';

import { CookingAlarm } from './alarm/CookingAlarm.native.js';
import { useCookingAlarm } from './alarm/useCookingAlarm.js';
import { CookingTimerDock } from './CookingTimerDock.native.js';
import { CookingTimerOffer } from './CookingTimerOffer.native.js';
import type { CookingRecipe } from './cookingViewProps.js';
import { CookingIngredientsColumn } from './ingredients/CookingIngredientsColumn.native.js';
import { CookingIngredientsSheet } from './ingredients/CookingIngredientsSheet.js';
import { panelForBand, useCookingIngredientsPanel } from './ingredients/useCookingIngredientsPanel.js';
import { cookingMessages } from './messages.js';
import { loadingFrame } from './cookingLoadingFrame.native.js';
import { framePhase, useLoadingPhase } from './loadingPhase.js';
import { ComingBelow } from './page/ComingBelow.native.js';
import { ComingBeside } from './page/ComingBeside.native.js';
import { ComingSteps } from './page/ComingSteps.native.js';
import { CookingAside } from './page/CookingAside.native.js';
import { CookingBody } from './page/CookingBody.native.js';
import { CookingDock } from './page/CookingDock.native.js';
import { CookingDockActions } from './page/CookingDockActions.native.js';
import { CookingEnd } from './page/CookingEnd.native.js';
import { CookingHeading } from './page/CookingHeading.native.js';
import { CookingPage } from './page/CookingPage.native.js';
import { CookingReading } from './page/CookingReading.native.js';
import { NowStep } from './page/NowStep.native.js';
import { NowStepLine } from './page/NowStepLine.native.js';
import { NowStepText } from './page/NowStepText.native.js';
import { pageMessages } from './page/pageMessages.js';
import { pageViewOf } from './page/pageView.js';
import { PreviousStep } from './page/PreviousStep.native.js';
import { ServingsNote } from './page/ServingsNote.native.js';
import { StepRule } from './page/StepRule.native.js';
import { useCookingRoom } from './room/useCookingRoom.native.js';
import { hasAsideColumn } from './room/cookingRoom.js';
import { timerDockRows } from './timer/timerDockRows.js';
import { useHoldingTimer } from './timer/useHoldingTimer.js';
import { stepSwipeResponderOf } from './stepSwipeResponder.native.js';
import { useCookingSessionDock } from './useCookingSessionDock.js';
import { useCookingSessionScreen, type CookingSessionScreenModel } from './useCookingSessionScreen.js';
import type { CookingHeadingProps } from './page/headingProps.js';

// Tamagui's own stacks take no responder handlers, so the swipe area is React Native's View, laid out by Tamagui. It
// fills the scroller, so the calm ground under a short step still reaches the dock.
const SwipeArea = styled(View, { name: 'CookingSwipeArea', flexGrow: 1 });

/** @sideEffect Ticks or unticks the line in the kept session. */
function toggleLine(session: CookingSessionScreenModel['session'], index: number): void {
    if (session.isTicked(index)) {
        session.untick(index);
    } else {
        session.tick(index);
    }
}

/** What the Done page draws, beside the timer rows that stay in its dock. */
interface DonePageProps {
    readonly recipeTitle: string;
    readonly exit: CookingHeadingProps['exit'];
    readonly done: CookingSessionScreenModel['done'];
    readonly children: ReactNode;
}

/**
 * The page once every step is done.
 *
 * @componentKind orchestration
 */
const DonePage: FC<DonePageProps> = ({ recipeTitle, exit, done, children }) => (
    <CookingPage>
        <CookingHeading exit={exit} />
        <CookingBody>
            <CookingReading label={recipeTitle}>
                <ScrollerArea ground="readingGround">
                    {done === null ? null : (
                        <CookingEnd title={done.title} enjoy={done.enjoy} screenNote={done.screenNote} />
                    )}
                    <StepRule />
                </ScrollerArea>
                <ScrollerArea ground="paperCalm">{null}</ScrollerArea>
            </CookingReading>
        </CookingBody>
        <CookingDock ground="paperRaised">
            {children}
            {done === null ? null : <CookingDockActions {...done.actions} />}
        </CookingDock>
    </CookingPage>
);

/** Props for {@link CookingSessionScreen}. */
export interface CookingSessionScreenProps {
    /** The recipe to cook, read once when the session opens. */
    readonly recipe: CookingRecipe;
    /** Exit, Back on step 1 and Back to the recipe: to the recipe page. */
    readonly onLeave: () => void;
    /** The window's width, for the swipe's far edge zone. */
    readonly width: number;
}

/**
 * The native cooking session.
 *
 * @componentKind orchestration
 */
export const CookingSessionScreen: FC<CookingSessionScreenProps> = ({ recipe, onLeave, width }) => {
    const model = useCookingSessionScreen({ recipe, onLeave, holding: useHoldingTimer() });
    const copy = useMessages(cookingMessages);
    const pageCopy = useMessages(pageMessages);
    const wide = hasAsideColumn(useCookingRoom());
    const panel = panelForBand(useCookingIngredientsPanel({ recipe, copy, locale: useLocale(), wide }), wide);
    const { session, done, hasPrevious, hasNext, goForward, goBack, exit } = model;
    const { focusStore, timerDock } = useCookingSessionDock({
        recipe,
        position: session.place.position,
        finished: done !== null,
        moves: model.moves,
    });
    const alarm = useCookingAlarm({
        recipe,
        sheetOpen: panel.sheet?.open === true,
        focus: focusStore,
        focusAfterGone: timerDock.focusAfterGone,
    });
    const alarmDialog = alarm === undefined ? null : <CookingAlarm {...alarm} />;
    const dock =
        timerDock.rows.length === 0 ? null : <CookingTimerDock>{timerDockRows(timerDock.rows)}</CookingTimerDock>;
    const { loading } = session;
    const loadingPhaseNow = useLoadingPhase(loading);

    // Nothing is drawn of a step the cook may not be on until the kept session has answered.
    if (loading) {
        const phase = framePhase(loadingPhaseNow);

        return loadingFrame({ copy, phase, onLeave });
    }

    const exitButton = { label: exit.label, name: copy.top.exitA11y, onPress: exit.onPress };
    const ingredients =
        panel.topAction === undefined ? undefined : { ...panel.topAction, expanded: panel.sheet?.open === true };
    const view = pageViewOf({
        session,
        recipe,
        started: timerDock.started,
        copy: { duration: copy.duration, lastStep: pageCopy.lastStep },
    });

    if (done !== null || view.kind === 'end') {
        return (
            <FocusRequestProvider store={focusStore}>
                <DonePage recipeTitle={recipe.title} exit={exitButton} done={done}>
                    {dock}
                </DonePage>
                {alarmDialog}
            </FocusRequestProvider>
        );
    }

    const { now, coming, previous, lastWords } = view;
    const onlyLine = now.lines.length === 1 ? now.lines[0] : undefined;
    const comingSteps = (
        <ScrollerArea ground="paperCalm">
            <ComingSteps coming={coming} stepCount={now.total} lastWords={lastWords} />
        </ScrollerArea>
    );

    return (
        <FocusRequestProvider store={focusStore}>
            <CookingPage>
                <CookingHeading
                    exit={exitButton}
                    place={model.placeLabels}
                    {...(ingredients === undefined ? {} : { ingredients })}
                />
                <CookingBody>
                    {/* A new step is a new scroller, so it opens at its top. */}
                    <CookingReading key={now.number} label={recipe.title}>
                        <SwipeArea
                            collapsable={false}
                            {...stepSwipeResponderOf({
                                width,
                                hasPrevious,
                                hasNext,
                                onNext: goForward,
                                onBack: goBack,
                            })}
                        >
                            <ScrollerArea ground="readingGround">
                                {previous === undefined || !wide ? null : (
                                    <PreviousStep step={previous} stepCount={now.total} />
                                )}
                                <NowStep
                                    label={model.place}
                                    stepCount={now.total}
                                    {...(onlyLine === undefined ? {} : { number: now.number })}
                                >
                                    {onlyLine === undefined ? (
                                        // The position is a line's identity: a step's lines never move.
                                        Array.from(now.lines.entries(), ([index, line]) => (
                                            <NowStepLine
                                                key={index}
                                                line={line}
                                                stepCount={now.total}
                                                onToggle={() => toggleLine(session, index)}
                                            />
                                        ))
                                    ) : (
                                        <NowStepText line={onlyLine} stepCount={now.total} />
                                    )}
                                    {panel.scaleNote === undefined ? null : <ServingsNote note={panel.scaleNote} />}
                                    {timerDock.offer === undefined ? null : (
                                        // A control: no fade lies over it at an edge.
                                        <ScrollerControl>
                                            <CookingTimerOffer offer={timerDock.offer} />
                                        </ScrollerControl>
                                    )}
                                    {timerDock.offer === undefined && !timerDock.started ? <StepRule /> : null}
                                </NowStep>
                            </ScrollerArea>
                            <ComingBelow>{comingSteps}</ComingBelow>
                        </SwipeArea>
                    </CookingReading>
                    <ComingBeside key={`beside-${String(now.number)}`} label={pageCopy.comingSteps}>
                        {comingSteps}
                    </ComingBeside>
                    {panel.column === undefined ? null : (
                        <CookingAside label={copy.top.ingredients} scrollerLabel={panel.column.view.title}>
                            <CookingIngredientsColumn {...panel.column} />
                        </CookingAside>
                    )}
                </CookingBody>
                <CookingDock ground="paperRaised">
                    {dock}
                    <CookingDockActions {...model.actions} />
                </CookingDock>
            </CookingPage>
            {panel.sheet === undefined ? null : (
                <CookingIngredientsSheet {...panel.sheet} hidden={alarm !== undefined} />
            )}
            {alarmDialog}
        </FocusRequestProvider>
    );
};
