/**
 * @module CookingSessionScreen — the session-level orchestration of native cooking mode: the steps and Done. Mounted by
 * `CookingScreen` only once the recipe has steps to cook. The model is `useCookingSessionScreen`'s, shared with web; this
 * screen nests the page's parts and adds only what is native's own: the step swipe.
 * The read-level states are `CookingScreen`'s, so the read always wins over the session; until the kept
 * session answers, this screen draws the same loading frame.
 *
 * @pattern Composite — the page, its body and its dock are composed here through `children`
 * @pattern Mediator — the session model, the swipe rule and the render components meet here, so no render component knows another
 * @pattern Inversion of Control — the screen provides the focus-request store of its parent to its controls, so
 *     the dock and the controls never reach for each other
 */
import { useLocale, useMessages } from '@commise/i18n/react';
import { ScrollerArea } from '@commise/ui/fading-scroller';
import { FocusRequestProvider } from '@commise/ui/focus-request';
import { type FC, type ReactElement } from 'react';
import { View } from 'react-native';
import { styled } from 'tamagui';

import { CookingAlarm } from './alarm/CookingAlarm.native.js';
import { useCookingAlarm } from './alarm/useCookingAlarm.js';
import type { CookingRecipe } from './cookingViewProps.js';
import { CookingIngredientsColumn } from './ingredients/CookingIngredientsColumn.native.js';
import { CookingIngredientsSheet } from './ingredients/CookingIngredientsSheet.js';
import { panelForBand, useCookingIngredientsPanel } from './ingredients/useCookingIngredientsPanel.js';
import { cookingMessages } from './messages.js';
import { loadingFrame } from './cookingLoadingFrame.js';
import { framePhase, useLoadingPhase } from './loadingPhase.js';
import { ComingBelow } from './page/ComingBelow.native.js';
import { ComingBeside } from './page/ComingBeside.native.js';
import { ComingSteps } from './page/ComingSteps.native.js';
import { CookingAside } from './page/CookingAside.native.js';
import { CookingBody } from './page/CookingBody.native.js';
import { CookingEnd } from './page/CookingEnd.native.js';
import { CookingEndReading } from './page/CookingEndReading.native.js';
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
import { useHoldingTimers } from './timer/useHoldingTimers.js';
import { stepSwipeResponderOf } from './stepSwipeResponder.native.js';
import { cookingDockElement } from './cookingDockElement.js';
import { startOfferElement } from './timerSection/startOfferElement.js';
import { useCookingSectionScreen } from './useCookingSectionScreen.js';
import { useTapToClose, type TapHandlers } from './useTapToClose.native.js';
import { useCookingSessionScreen, type CookingDoneView } from './useCookingSessionScreen.js';
import type { CookingHeadingProps } from './page/headingProps.js';

// Tamagui's own stacks take no responder handlers, so the swipe area is React Native's View, laid out by Tamagui. It
// fills the scroller, so the calm ground under a short step still reaches the dock.
const SwipeArea = styled(View, { name: 'CookingSwipeArea', flexGrow: 1 });
// Plain views: they hear a touch end, and stay out of the screen reader's tree.
const PageArea = styled(View, { name: 'CookingPageArea' });
const ReadingArea = styled(View, { name: 'CookingReadingArea', flex: 1, minHeight: 0 });

/** What {@link doneFrame} draws from. */
interface DoneFrameInput {
    readonly recipeTitle: string;
    readonly exit: CookingHeadingProps['exit'];
    readonly done: CookingDoneView;
    /** What a tap on the page does while the section is open. */
    readonly tap: TapHandlers;
    readonly stepHidden: boolean;
    readonly dock: ReactElement;
}

/**
 * The page once every step is done. A function and not a component, so the page and its dock stay mounted on Finish.
 * Pure.
 */
const doneFrame = ({ recipeTitle, exit, done, tap, stepHidden, dock }: DoneFrameInput) => (
    <CookingPage>
        <PageArea flex={1} minHeight={0} {...tap}>
            <CookingHeading exit={exit} />
            <ReadingArea display={stepHidden ? 'none' : 'flex'}>
                <CookingBody>
                    <CookingEndReading label={recipeTitle}>
                        <ScrollerArea ground="readingGround">
                            <CookingEnd title={done.title} words={done.enjoy} screenNote={done.screenNote} />
                            <StepRule />
                        </ScrollerArea>
                        <ScrollerArea ground="paperCalm">{null}</ScrollerArea>
                    </CookingEndReading>
                </CookingBody>
            </ReadingArea>
        </PageArea>
        {dock}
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
    const model = useCookingSessionScreen({ recipe, onLeave, holding: useHoldingTimers() });
    const copy = useMessages(cookingMessages);
    const pageCopy = useMessages(pageMessages);
    const room = useCookingRoom();
    const wide = hasAsideColumn(room);
    const panel = panelForBand(useCookingIngredientsPanel({ recipe, copy, locale: useLocale(), wide }), wide);
    const { session, done, hasPrevious, hasNext, exit } = model;
    const screen = useCookingSectionScreen(recipe, model);
    const { focusStore, section, layout, started, goForward, goBack, focusAfterGone } = screen;
    const open = section.view.kind === 'open';
    const alarm = useCookingAlarm({
        shown: !session.loading,
        recipe,
        sheetOpen: panel.sheet?.open === true,
        sectionOpen: open,
        focus: focusStore,
        focusAfterGone,
    });
    const alarmDialog = alarm === undefined ? null : <CookingAlarm key="alarm" {...alarm} />;
    const tap = useTapToClose(open ? section.closeQuietly : undefined);
    const { loading } = session;
    const loadingPhaseNow = useLoadingPhase(loading);

    // Nothing is drawn of a step the cook may not be on until the kept session has answered.
    if (loading) {
        const phase = framePhase(loadingPhaseNow);

        return loadingFrame({ copy, phase, onLeave });
    }

    const dock = cookingDockElement(screen, screen.doneActions);
    const stepHidden = layout?.step === 'hidden';

    if (done !== null) {
        return (
            <FocusRequestProvider store={focusStore}>
                {doneFrame({ recipeTitle: recipe.title, exit, done, tap, stepHidden, dock })}
                {alarmDialog}
            </FocusRequestProvider>
        );
    }

    const { now, coming, previous, lastWords } = pageViewOf({
        session,
        recipe,
        started,
        copy: { duration: copy.duration, lastStep: pageCopy.lastStep },
    });
    const start = startOfferElement(section, { room, stepCount: now.total });
    const onlyLine = now.lines.length === 1 ? now.lines[0] : undefined;
    const comingSteps = (
        <ScrollerArea ground="paperCalm">
            <ComingSteps coming={coming} stepCount={now.total} lastWords={lastWords} />
        </ScrollerArea>
    );

    return (
        <FocusRequestProvider store={focusStore}>
            <CookingPage>
                <PageArea flex={1} minHeight={0} {...tap}>
                    <CookingHeading
                        exit={exit}
                        place={model.placeLabels}
                        {...(panel.topAction === undefined ? {} : { ingredients: panel.topAction })}
                    />
                    <ReadingArea display={stepHidden ? 'none' : 'flex'}>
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
                                                        onToggle={() => {
                                                            session.toggleLine(index);
                                                        }}
                                                    />
                                                ))
                                            ) : (
                                                <NowStepText line={onlyLine} stepCount={now.total} />
                                            )}
                                            {panel.scaleNote === undefined ? null : (
                                                <ServingsNote note={panel.scaleNote} />
                                            )}
                                            {start ?? <StepRule />}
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
                    </ReadingArea>
                </PageArea>
                {dock}
            </CookingPage>
            {panel.sheet === undefined ? null : (
                <CookingIngredientsSheet {...panel.sheet} hidden={alarm !== undefined} />
            )}
            {alarmDialog}
        </FocusRequestProvider>
    );
};
