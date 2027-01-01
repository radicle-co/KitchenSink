'use client';

/**
 * @module CookingSessionScreen — the session-level orchestration of web cooking mode: the steps and Done. Mounted by
 * `CookingScreen` only once the recipe has steps to cook, so the session never opens on an empty recipe. The model is
 * `useCookingSessionScreen`'s; this screen nests the page's parts and adds the web's own behaviour: the ← / → keys and
 * the swipe. The read-level states (loading, error, gone, no
 * steps) are `CookingScreen`'s, so the read always wins over the session; until the kept session answers, this screen
 * draws the same loading frame.
 *
 * @pattern Composite — the page, its body and its dock are composed here through `children`
 * @pattern Mediator — the session model, the web's key and swipe adapters and the render components meet here, so no render component knows another
 * @pattern Inversion of Control — the screen provides the focus-request store the dock hook made to its controls, so
 *     the dock and the controls never reach for each other
 */
import { FocusRequestProvider } from '@commise/ui/focus-request';
import { ScrollerArea, ScrollerControl } from '@commise/ui/fading-scroller';
import { useLocale, useMessages } from '@commise/i18n/react';
import type { FC } from 'react';

import { CookingAlarm } from './alarm/CookingAlarm.js';
import { useCookingAlarm } from './alarm/useCookingAlarm.js';
import { CookingFootInsets } from './CookingFootInsets.js';
import { CookingTimerOffer } from './CookingTimerOffer.js';
import { CookingTimerDock } from './CookingTimerDock.js';
import { CookingIngredientsColumn } from './ingredients/CookingIngredientsColumn.js';
import { CookingIngredientsSheet } from './ingredients/CookingIngredientsSheet.js';
import { useCookingIngredientsPanel } from './ingredients/useCookingIngredientsPanel.js';
import { cookingMessages } from './messages.js';
import { loadingFrame } from './cookingLoadingFrame.js';
import { framePhase, useLoadingPhase } from './loadingPhase.js';
import { ComingBelow } from './page/ComingBelow.js';
import { ComingBeside } from './page/ComingBeside.js';
import { ComingSteps } from './page/ComingSteps.js';
import { CookingAside } from './page/CookingAside.js';
import { CookingBody } from './page/CookingBody.js';
import { CookingDock } from './page/CookingDock.js';
import { CookingDockActions } from './page/CookingDockActions.js';
import { CookingEnd } from './page/CookingEnd.js';
import { CookingHeading } from './page/CookingHeading.js';
import { CookingPage } from './page/CookingPage.js';
import { CookingReading } from './page/CookingReading.js';
import { NowStep } from './page/NowStep.js';
import { NowStepLine } from './page/NowStepLine.js';
import { NowStepText } from './page/NowStepText.js';
import { PAGE_CLASS } from './page/pageLayout.js';
import { pageMessages } from './page/pageMessages.js';
import { pageViewOf } from './page/pageView.js';
import { PreviousStep } from './page/PreviousStep.js';
import { ServingsNote } from './page/ServingsNote.js';
import { StepRule } from './page/StepRule.js';
import { useCookingRoom } from './room/useCookingRoom.js';
import { hasAsideColumn } from './room/cookingRoom.js';
import { timerDockRows } from './timer/timerDockRows.js';
import { useHoldingTimer } from './timer/useHoldingTimer.js';
import type { CookingRecipe } from './cookingViewProps.js';
import { useArrowKeys } from './useArrowKeys.js';
import { useCookingSessionDock } from './useCookingSessionDock.js';
import { useCookingSessionScreen } from './useCookingSessionScreen.js';
import { useStepSwipe } from './useStepSwipe.js';

/** Props for {@link CookingSessionScreen}. */
export interface CookingSessionScreenProps {
    /** The recipe to cook, read once when the session opens. */
    readonly recipe: CookingRecipe;
    /** Exit, Back on step 1 and Back to the recipe: to the recipe page. */
    readonly onLeave: () => void;
}

/**
 * The web cooking session.
 *
 * @componentKind orchestration
 */
export const CookingSessionScreen: FC<CookingSessionScreenProps> = ({ recipe, onLeave }) => {
    const model = useCookingSessionScreen({ recipe, onLeave, holding: useHoldingTimer() });
    const copy = useMessages(cookingMessages);
    const pageCopy = useMessages(pageMessages);
    const panel = useCookingIngredientsPanel({
        recipe,
        copy,
        locale: useLocale(),
        wide: hasAsideColumn(useCookingRoom()),
    });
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
    const finished = done !== null;

    // The keys and the swipe only move between steps: leaving on step 1 and finishing on the last are the buttons' alone.
    useArrowKeys(
        finished || loading
            ? undefined
            : {
                  forward: () => {
                      if (hasNext) {
                          goForward();
                      }
                  },
                  back: () => {
                      if (hasPrevious) {
                          goBack();
                      }
                  },
              },
    );
    const swipe = useStepSwipe({ hasPrevious, hasNext, onNext: goForward, onBack: goBack });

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
                <CookingFootInsets>
                    <CookingPage>
                        <CookingHeading exit={exitButton} />
                        <CookingBody>
                            <CookingReading label={recipe.title}>
                                <ScrollerArea ground="readingGround">
                                    {done === null ? null : (
                                        <CookingEnd
                                            title={done.title}
                                            enjoy={done.enjoy}
                                            screenNote={done.screenNote}
                                        />
                                    )}
                                    <StepRule />
                                </ScrollerArea>
                                <ScrollerArea ground="paperCalm">{null}</ScrollerArea>
                            </CookingReading>
                        </CookingBody>
                        <CookingDock ground="paperRaised">
                            {dock}
                            {done === null ? null : <CookingDockActions {...done.actions} />}
                        </CookingDock>
                    </CookingPage>
                </CookingFootInsets>
                {alarmDialog}
            </FocusRequestProvider>
        );
    }

    const { now, coming, previous, lastWords } = view;
    const toggleOf = (index: number) => () => {
        if (session.isTicked(index)) {
            session.untick(index);
        } else {
            session.tick(index);
        }
    };
    const onlyLine = now.lines.length === 1 ? now.lines[0] : undefined;
    const comingSteps = (
        <ScrollerArea ground="paperCalm">
            <ComingSteps coming={coming} stepCount={now.total} lastWords={lastWords} />
        </ScrollerArea>
    );

    return (
        <FocusRequestProvider store={focusStore}>
            <CookingFootInsets>
                <CookingPage>
                    <CookingHeading
                        exit={exitButton}
                        place={model.placeLabels}
                        {...(ingredients === undefined ? {} : { ingredients })}
                    />
                    <CookingBody>
                        {/* A new step is a new scroller, so it opens at its top. */}
                        <CookingReading key={now.number} label={recipe.title}>
                            {/* The swipe surface: pan-y leaves vertical scrolling to the browser,
                                so a sideways touch is ours. */}
                            <div data-cooking-swipe className="flex grow touch-pan-y flex-col" {...swipe}>
                                <ScrollerArea ground="readingGround">
                                    {previous === undefined ? null : (
                                        <div className={PAGE_CLASS.desktopOnly}>
                                            <PreviousStep step={previous} stepCount={now.total} />
                                        </div>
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
                                                    onToggle={toggleOf(index)}
                                                />
                                            ))
                                        ) : (
                                            <NowStepText line={onlyLine} stepCount={now.total} />
                                        )}
                                        {panel.scaleNote === undefined ? null : (
                                            <ServingsNote note={panel.scaleNote.note} />
                                        )}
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
                            </div>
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
                {panel.sheet === undefined ? null : <CookingIngredientsSheet {...panel.sheet} />}
            </CookingFootInsets>
            {alarmDialog}
        </FocusRequestProvider>
    );
};
