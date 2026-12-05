/**
 * @module @commise/ui/snackbar — the native {@link SnackbarOutlet}: the place an open window offers the snackbar host.
 *
 * A React Native `Modal` is a window of its own, so a snackbar the host draws at the app root sits under an open sheet
 * or dialog, where its Undo cannot be reached. `OverlayHost` mounts one outlet in every window it opens. While the
 * window presents, the outlet registers with the host and keeps a polite `status` region mounted, empty until the host
 * hands it the snackbar. The region exists before any snackbar arrives, which is what lets the change be announced.
 * Only the outlet on top draws, and the host draws in its own place only while no outlet is registered, so the snackbar
 * is in one place at a time and is read out once.
 *
 * It is an orchestration component: it owns the registration with the host, measures its own snackbar, asks the pure
 * policy (`snackbarLiftOf`) where it goes from what the window's sheet reports, and draws a styled region. The policy:
 * `SNACKBAR_GAP` above a pinned footer's top (designer D78), above the top edge of a menu panel that does not scroll,
 * or above the window's own bottom safe area otherwise. When a non-scrolling panel leaves no room above it, the snackbar
 * is HELD: it stays mounted and measured but unseen, out of reach of touch and of assistive tech, and the host pauses
 * its timer (`hold`). Its layer is above the sheet engine's frame (`WINDOW_LAYERS`).
 *
 * shortcut: the offset counts from the window's foot, so with the keyboard open (`KeyboardLift` lifts the panel and its
 * footer) a footerless sheet reports no panel facts and keeps the window foot, where the snackbar can sit under the
 * keyboard; lift it by the keyboard height when a sheet with an input shows one.
 *
 * @pattern Mediator — a drawing slot the snackbar host's Mediator fills; the queue, the timer and the pause stay in the
 *     host
 * @pattern Specification — the placement is `snackbarLiftOf`'s pure predicate-and-pick over measured facts
 */
import { useContext, useEffect, useId, useState, type FC } from 'react';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { styled, View } from 'tamagui';

import { WINDOW_LAYERS } from '../overlay/windowLayers.js';
import { SNACKBAR_GAP } from './props.js';
import { NO_SHEET_FACTS, snackbarLiftOf, type SnackbarSheetFacts } from './snackbarLift.js';
import { SnackbarOutletContext } from './snackbarOutletContext.js';
import { WindowAnnouncementSlot } from './WindowAnnouncementSlot.js';

/** Presentational: the region across the window's foot that the snackbar centres in. It takes no touches itself. */
const OutletRegion = styled(View, {
    name: 'SnackbarOutletRegion',
    // The status region must keep its own native node, or a screen reader cannot find it to announce into.
    collapsable: false,
    position: 'absolute',
    left: '$4',
    right: '$4',
    alignItems: 'center',
    // Above the sheet engine's frame: a `zIndex` beats sibling order.
    zIndex: WINDOW_LAYERS.snackbar,
    pointerEvents: 'box-none',
});

/**
 * Presentational: the box around the snackbar, mounted only while one shows, so its height is the snackbar's and a new
 * snackbar is measured at mount. It keeps the bar's own width rule (it fills the region and centres the bar).
 */
const SnackbarBox = styled(View, { name: 'SnackbarOutletBox', width: '100%', alignItems: 'center' });

/** Props for {@link SnackbarOutlet}. */
export interface SnackbarOutletProps {
    /** Whether the window is open for the cook now: `false` while it is held or its exit plays. */
    readonly presenting: boolean;
    /** How many windows deep this window is: 1 when opened from the app, 2 inside another window, and so on. */
    readonly depth: number;
    /**
     * What the window's sheet reports, so the snackbar clears what sits at the window's foot (`snackbarLiftOf`). Absent
     * for a window with no sheet, which keeps the window foot.
     */
    readonly sheetFacts?: SnackbarSheetFacts;
}

/**
 * The snackbar's place in one open window.
 *
 * @param props - Whether the window presents, how deep it is nested, and the height of its pinned footer.
 * @returns The window's status region, holding the snackbar when this outlet is on top; nothing outside a host or
 *     while the window does not present.
 * @sideEffect Registers the outlet with the host while the window presents.
 */
export const SnackbarOutlet: FC<SnackbarOutletProps> = ({ presenting, depth, sheetFacts = NO_SHEET_FACTS }) => {
    const outlets = useContext(SnackbarOutletContext);
    const token = useId();
    const insets = useSafeAreaInsets();
    const register = outlets?.register;
    const { height: windowHeight } = useWindowDimensions();
    // The measured height of one snackbar, by its id: a new snackbar is measured afresh, never at the last one's height.
    const [measured, setMeasured] = useState<{ readonly id: number | undefined; readonly height: number }>({
        id: undefined,
        height: 0,
    });

    // Registration is a subscription to the host's outlet stack, held for as long as the window presents.
    useEffect(() => {
        if (!presenting || register === undefined) {
            return undefined;
        }

        return register({ token, depth });
    }, [presenting, register, token, depth]);

    // Nothing is drawn here, so no height is known: the next snackbar is measured fresh (set while rendering, no effect).
    const drawing = outlets?.top === token && outlets.snackbar !== null;
    const snackbarId = outlets?.snackbarId;

    if (!drawing && measured.height !== 0) {
        setMeasured({ id: undefined, height: 0 });
    }

    const snackbarHeight = drawing && measured.id === snackbarId ? measured.height : 0;

    const placement = snackbarLiftOf({
        ...sheetFacts,
        windowHeight,
        topInset: insets.top,
        bottomInset: insets.bottom,
        snackbarHeight: snackbarHeight > 0 ? snackbarHeight : undefined,
    });
    const place =
        placement.kind === 'hidden' || placement.kind === 'held'
            ? { bottom: insets.bottom + SNACKBAR_GAP }
            : { bottom: placement.lift };
    const held = placement.kind === 'held';
    const unseen = held || placement.kind === 'hidden';
    const hold = outlets?.hold;

    // @sideEffect Tells the host this outlet holds the snackbar, which pauses its timer; the host clears the reason when
    // the outlet unregisters, so a close that unmounts it cannot leave the timer paused.
    useEffect(() => {
        hold?.(token, held);
    }, [hold, token, held]);

    if (outlets === null || !presenting) {
        return null;
    }

    return (
        <>
            <WindowAnnouncementSlot isTop={outlets.top === token} />
            <OutletRegion collapsable={false} role="status" aria-live="polite" {...place}>
                {drawing ? (
                    <SnackbarBox
                        key={snackbarId}
                        // The box flips opacity and pointerEvents when held, so keep its native node: otherwise Fabric
                        // moves its children between parents, which crashes Android on a closing screen.
                        collapsable={false}
                        // Unmeasured, or held: still mounted so it keeps being measured, but unseen, out of reach of
                        // touch and hidden from assistive tech.
                        opacity={unseen ? 0 : 1}
                        pointerEvents={unseen ? 'none' : 'box-none'}
                        aria-hidden={unseen}
                        importantForAccessibility={unseen ? 'no-hide-descendants' : 'auto'}
                        onLayout={(event) => {
                            setMeasured({ id: snackbarId, height: event.nativeEvent.layout.height });
                        }}
                    >
                        {outlets.snackbar}
                    </SnackbarBox>
                ) : null}
            </OutletRegion>
        </>
    );
};
