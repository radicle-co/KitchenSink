'use client';

/**
 * @module CookingSessionScreen — the session-level orchestration of web cooking mode: the steps and Done. Mounted by
 * `CookingScreen` only once the recipe has steps to cook, so the session never opens on an empty recipe. The model is
 * `useCookingSessionScreen`'s; this screen draws it and adds the web's own behaviour: the ← / → keys, the swipe, the
 * polite announcement of a step change, and moving focus to Done's title. The read-level states (loading, error, gone, no
 * steps) are `CookingScreen`'s, so the read always wins over the session; until the kept session answers, this screen
 * draws the same loading frame.
 *
 * @pattern Mediator — the session model, the web's key and swipe adapters and the render components meet here, so no render component knows another
 * @pattern Inversion of Control — the screen provides the focus-request store the dock hook made to its controls, so
 *     the dock and the controls never reach for each other
 */
import { FocusRequestProvider } from '@commise/ui/focus-request';
import { LiveRegion } from '@commise/ui/live-region';
import { useLocale, useMessages } from '@commise/i18n/react';
import { useEffect, type FC } from 'react';

import { CookingAlarm } from './alarm/CookingAlarm.js';
import { useCookingAlarm } from './alarm/useCookingAlarm.js';
import { COOKING_DONE_TITLE_ID, CookingDone } from './CookingDone.js';
import { CookingDoneActions } from './CookingDoneActions.js';
import { CookingFootInsets } from './CookingFootInsets.js';
import { CookingFrame } from './CookingFrame.js';
import { CookingNav } from './CookingNav.js';
import { CookingNextPreview } from './CookingNextPreview.js';
import { CookingStep } from './CookingStep.js';
import { CookingTimerOffer } from './CookingTimerOffer.js';
import { CookingTimerDock } from './CookingTimerDock.js';
import { CookingTopBar } from './CookingTopBar.js';
import { CookingIngredientsColumn } from './ingredients/CookingIngredientsColumn.js';
import { CookingIngredientsSheet } from './ingredients/CookingIngredientsSheet.js';
import { CookingScaleNote } from './ingredients/CookingScaleNote.js';
import { useCookingIngredientsPanel } from './ingredients/useCookingIngredientsPanel.js';
import { cookingMessages } from './messages.js';
import { loadingFrame } from './cookingLoadingFrame.js';
import { framePhase, useLoadingPhase } from './loadingPhase.js';
import { timerDockRows } from './timer/timerDockRows.js';
import { useHoldingTimer } from './timer/useHoldingTimer.js';
import type { CookingRecipe } from './cookingViewProps.js';
import { useArrowKeys } from './useArrowKeys.js';
import { useCookingFocusRecovery } from './useCookingFocusRecovery.js';
import { useCookingSessionDock } from './useCookingSessionDock.js';
import { useCookingSessionScreen } from './useCookingSessionScreen.js';
import { useIsTwoColumn } from './useIsTwoColumn.js';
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
    const panel = useCookingIngredientsPanel({
        recipe,
        copy,
        locale: useLocale(),
        wide: useIsTwoColumn(),
    });
    const { focusStore, timerDock } = useCookingSessionDock({
        recipe,
        position: model.session.place.position,
        finished: model.done !== null,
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
    const { done, hasPrevious, hasNext, goForward, goBack } = model;
    const { loading } = model.session;
    const loadingPhaseNow = useLoadingPhase(loading);
    const finished = done !== null;

    // Focus has no declarative form, so Done's title takes it in an effect, found by its id: a ref would need an entry
    // in the ref register for one focus call.
    // The focus a Cancel or Stop lost when it took the last row off Done comes through the focus store instead.
    useEffect(() => {
        if (finished) {
            document.getElementById(COOKING_DONE_TITLE_ID)?.focus();
        }
    }, [finished]);

    useCookingFocusRecovery({
        moves: model.moves,
        tickedCount: model.session.tickedCount,
        everyLineTicked: model.session.everyLineTicked,
        finished,
    });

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

    if (done !== null) {
        return (
            <FocusRequestProvider store={focusStore}>
                <CookingFootInsets>
                    <CookingFrame
                        topBar={<CookingTopBar exit={model.exit} />}
                        busy={false}
                        body={<CookingDone title={done.title} enjoy={done.enjoy} screenNote={done.screenNote} />}
                        foot={{
                            actions: <CookingDoneActions backToRecipe={done.backToRecipe} cookAgain={done.cookAgain} />,
                        }}
                    >
                        {dock}
                    </CookingFrame>
                </CookingFootInsets>
                {alarmDialog}
            </FocusRequestProvider>
        );
    }

    const { nav, preview } = model;

    return (
        <FocusRequestProvider store={focusStore}>
            <CookingFootInsets>
                <CookingFrame
                    busy={false}
                    {...(panel.column === undefined ? {} : { column: <CookingIngredientsColumn {...panel.column} /> })}
                    topBar={
                        <CookingTopBar
                            exit={model.exit}
                            place={{ text: model.place, tone: 'ink' }}
                            {...(panel.topAction === undefined ? {} : { ingredients: panel.topAction })}
                        />
                    }
                    body={
                        <>
                            {/* The swipe surface: pan-y leaves vertical scrolling to the browser,
                        so a sideways touch is ours. */}
                            <div data-cooking-swipe className="touch-pan-y" {...swipe}>
                                <CookingStep {...model.step}>
                                    {timerDock.offer === undefined ? null : (
                                        <CookingTimerOffer offer={timerDock.offer} />
                                    )}
                                </CookingStep>
                            </div>
                            {panel.scaleNote === undefined ? null : (
                                <div className="px-4 pb-4">
                                    <CookingScaleNote {...panel.scaleNote} />
                                </div>
                            )}
                            <LiveRegion politeness="polite" visuallyHidden announceOnMount occurrence={model.moves}>
                                {model.announcement}
                            </LiveRegion>
                            {preview === undefined ? null : <CookingNextPreview preview={preview} place="body" />}
                        </>
                    }
                    foot={{
                        ...(preview === undefined
                            ? {}
                            : { preview: <CookingNextPreview preview={preview} place="foot" /> }),
                        actions: (
                            <CookingNav
                                disabled={false}
                                back={{ label: nav.back.label, accessibilityLabel: nav.back.a11yName, onPress: goBack }}
                                forward={{
                                    label: nav.forward.label,
                                    accessibilityLabel: nav.forward.a11yName,
                                    onPress: goForward,
                                    tone: nav.forward.filled ? 'filled' : 'quiet',
                                }}
                            />
                        ),
                    }}
                >
                    {dock}
                </CookingFrame>
                {panel.sheet === undefined ? null : <CookingIngredientsSheet {...panel.sheet} />}
            </CookingFootInsets>
            {alarmDialog}
        </FocusRequestProvider>
    );
};
