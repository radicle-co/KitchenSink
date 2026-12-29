/**
 * @module @commise/ui/snackbar — the native {@link SnackbarHost}: mounted once per app (at the native root), it gives
 * screens `useSnackbar` and draws the one snackbar on screen.
 *
 * The snackbar sits in a pass-through overlay over the app, 16 pt above the bottom chrome (read from the page's
 * `PageFootContext` height while the host renders, so it follows the page it lands on), in a polite `status` region
 * that is always mounted. ⚠️ Native has no hover, and React Native cannot see where the screen-reader cursor is, so
 * SC 2.2.1's pause is the stronger rule:
 * while a screen reader runs, the snackbar does not time out at all, and when it stops the snackbar runs out its own
 * remaining time.
 *
 * It also publishes the showing snackbar's measured height (`SnackbarClearanceContext`), so the floating create button
 * rises above the bar instead of sitting under it, and the drawn bar's frame in the window (`SnackbarBarContext`), so
 * each scroller can make room above it (plan 0014). The frame is the drawn snackbar's, not the region's: the region
 * spans the screen, and on an iPad the bar is narrower.
 *
 * A snackbar that cannot fit above a non-scrolling sheet is HELD (`snackbarLiftOf`): its outlet reports it with `hold`,
 * keyed by the outlet's token, and the host pauses the timer while the top outlet holds, alongside the screen reader's
 * pause. A held snackbar can wait without end behind a tall sheet, so the app leaving the foreground (`inactive` or
 * `background`) commits it at once: a kill must not lose an action the cook saw confirmed.
 *
 * An open sheet or dialog is a window of its own, above the app root, so while one is open the host hands the snackbar
 * to that window's outlet (`SnackbarOutlet`, mounted by `OverlayHost`) and draws nothing itself. The queue, the timer
 * and the pause stay here, so closing the window moves the snackbar back without ending it.
 *
 * @pattern Mediator — the host stands between the screens that ask and the one snackbar that shows; the queue's rules
 *     are the pure reducer's (State + Command)
 */
import { useCallback, useContext, useEffect, useMemo, useState, type FC } from 'react';
import { AccessibilityInfo, AppState, StyleSheet, View } from 'react-native';
import { View as TamaguiView } from 'tamagui';

import { measureFrameInWindow } from '../fieldReveal/measureField.native.js';
import { PageFootContext } from '../popupInsets/pageFootContext.js';
import { snackbarMaxWidth } from '../tokens/layout.js';
import { nativeTokens } from '../tokens/native.js';
import { SNACKBAR_GAP, type SnackbarHostProps } from './props.js';
import { SnackbarBarContext } from './snackbarBarContext.js';
import { SnackbarClearanceContext } from './snackbarClearanceContext.js';
import { SnackbarContext } from './snackbarContext.js';
import type { CoverRect } from './snackbarCover.js';
import { SnackbarOutletContext } from './snackbarOutletContext.js';
import {
    NO_OUTLETS,
    registerOutlet,
    topOutlet,
    unregisterOutlet,
    type SnackbarOutletEntry,
} from './snackbarOutlets.js';
import { UndoSnackbar } from './UndoSnackbar.native.js';
import { useSnackbarQueue } from './useSnackbarQueue.js';

const NO_HOLDERS: ReadonlySet<string> = new Set();

/** The holders with one token added or removed; the same set when nothing changes. Pure. */
function withHolder(holders: ReadonlySet<string>, token: string, held: boolean): ReadonlySet<string> {
    if (holders.has(token) === held) {
        return holders;
    }

    const next = new Set(holders);

    if (held) {
        next.add(token);
    } else {
        next.delete(token);
    }

    return next;
}

/** The native snackbar host. */
export const SnackbarHost: FC<SnackbarHostProps> = ({ children, subject }) => {
    const queue = useSnackbarQueue();
    // A value read while rendering, so the snackbar follows the page it lands on.
    const bottom = useContext(PageFootContext) + SNACKBAR_GAP;
    const [screenReader, setScreenReader] = useState(false);
    const [regionHeight, setRegionHeight] = useState(0);
    // The box around the drawn bar, and its frame as last measured.
    const [barNode, setBarNode] = useState<View | null>(null);
    const [barFrame, setBarFrame] = useState<CoverRect | null>(null);
    // Counts the layouts the region and the bar report, so a move at the same height (the page's foot, a rotation) is
    // measured too.
    const [barLayouts, setBarLayouts] = useState(0);
    const reportBarLayout = (): void => setBarLayouts((count) => count + 1);

    // A bar that left takes its frame with it, so the next one does not stand where it stood until measured. One
    // snackbar replacing another keeps it: the old view detaches and the new one attaches in one commit.
    if (barNode === null && barFrame !== null) {
        setBarFrame(null);
    }

    // @sideEffect Reads the bar's native layout.
    useEffect(() => {
        if (barNode === null) {
            return undefined;
        }

        let released = false;

        void measureFrameInWindow(barNode).then((frame) => {
            if (!released) {
                setBarFrame(frame);
            }
        });

        return () => {
            released = true;
        };
    }, [barNode, barLayouts]);
    const [outlets, setOutlets] = useState(NO_OUTLETS);
    // The outlets that hold the snackbar, by registration token.
    const [holders, setHolders] = useState<ReadonlySet<string>>(NO_HOLDERS);
    const register = useCallback((entry: SnackbarOutletEntry) => {
        setOutlets((stack) => registerOutlet(stack, entry));

        return () => {
            setOutlets((stack) => unregisterOutlet(stack, entry.token));
            // The reason goes with its outlet: a close that unmounts it before any callback must not leave the timer paused.
            setHolders((last) => withHolder(last, entry.token, false));
        };
    }, []);
    const hold = useCallback((token: string, held: boolean) => {
        setHolders((last) => withHolder(last, token, held));
    }, []);
    const { current, observeSubject } = queue;
    const action = current?.input.action;
    const currentId = current?.id;

    // The person the snackbars belong to: a change from a known person closes the one showing.
    useEffect(() => {
        observeSubject(subject);
    }, [observeSubject, subject]);

    // Whether a screen reader is running, now and as it changes.
    useEffect(() => {
        let mounted = true;

        void AccessibilityInfo.isScreenReaderEnabled().then((on) => {
            if (mounted) {
                setScreenReader(on);
            }
        });
        const subscription = AccessibilityInfo.addEventListener('screenReaderChanged', setScreenReader);

        return () => {
            mounted = false;
            subscription.remove();
        };
    }, []);

    const top = topOutlet(outlets);
    // Only the outlet on top counts: a sheet underneath that holds no longer pauses a snackbar drawn in the one above.
    const held = top !== undefined && holders.has(top);
    // The snackbar does not time out while a screen reader runs, nor while it is held; it runs on only when none holds it.
    const { pause, resume, expire } = queue;

    useEffect(() => {
        if (currentId === undefined) {
            return;
        }

        if (screenReader || held) {
            pause(currentId);
        } else {
            resume(currentId);
        }
    }, [screenReader, held, currentId, pause, resume]);

    // A held snackbar can wait without end behind a tall sheet, so the app leaving the foreground commits it: a kill
    // must not lose an action the cook saw confirmed. `inactive` counts: the app switcher is `inactive` on iOS.
    useEffect(() => {
        if (!held || currentId === undefined) {
            return undefined;
        }

        const subscription = AppState.addEventListener('change', (state) => {
            if (state === 'background' || state === 'inactive') {
                expire(currentId);
            }
        });

        return () => {
            subscription.remove();
        };
    }, [held, currentId, expire]);

    // Stable, so an effect that lists the api as a dependency does not rerun (and clean up) on every render here.
    const api = useMemo(() => ({ show: queue.show, withdraw: queue.withdraw }), [queue.show, queue.withdraw]);
    const actionProps =
        action === undefined || current === null
            ? {}
            : {
                  action: {
                      label: action.label,
                      onAction: () => {
                          queue.act(current.id, action);
                      },
                  },
              };
    const snackbar =
        current === null ? null : (
            <UndoSnackbar
                key={current.id}
                message={current.input.message}
                {...actionProps}
                onPause={() => {
                    queue.pause(current.id);
                }}
                onResume={() => {
                    queue.resume(current.id);
                }}
            />
        );

    return (
        <SnackbarContext value={api}>
            {/* The measured height, or 0 when nothing shows, so the floating create button can rise above the bar. */}
            <SnackbarClearanceContext value={current === null ? 0 : regionHeight}>
                <SnackbarBarContext value={current === null || top !== undefined ? null : barFrame}>
                    {/* An open window draws the snackbar instead, in its own outlet: the app root is under its window. */}
                    <SnackbarOutletContext value={{ register, top, snackbar, snackbarId: currentId, hold }}>
                        {children}
                    </SnackbarOutletContext>
                </SnackbarBarContext>
            </SnackbarClearanceContext>
            <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
                <View
                    collapsable={false}
                    role="status"
                    aria-live="polite"
                    pointerEvents="box-none"
                    onLayout={(event) => {
                        setRegionHeight(event.nativeEvent.layout.height);
                        reportBarLayout();
                    }}
                    style={[styles.region, { bottom }]}
                >
                    {top !== undefined || current === null ? null : (
                        <TamaguiView key={current.id} width="100%" maxWidth={snackbarMaxWidth}>
                            {/* Measured: React Native's own view, which stretches to the bar. */}
                            <View ref={setBarNode} collapsable={false} onLayout={reportBarLayout}>
                                {snackbar}
                            </View>
                        </TamaguiView>
                    )}
                </View>
            </View>
        </SnackbarContext>
    );
};

const styles = StyleSheet.create({
    region: {
        position: 'absolute',
        left: nativeTokens.spacing[4],
        right: nativeTokens.spacing[4],
        alignItems: 'center',
    },
});
