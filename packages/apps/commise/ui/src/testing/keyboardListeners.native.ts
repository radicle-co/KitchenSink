/**
 * @module @commise/ui/testing/keyboard-listeners — a test's way to hear which keyboard events a hook subscribes to, and
 * to fire them.
 *
 * react-native-web's `Keyboard` never sends an event, so a test replaces `addListener` with a recorder, fires an event
 * by name, and reads which events were subscribed to and removed. Two hosts that listen to one event both hear it, and
 * removing one listener leaves the other.
 *
 * @pattern Test Double (Spy) — records `Keyboard.addListener` and hands the test the listeners it was given
 */
import { Keyboard, type EmitterSubscription, type KeyboardEvent, type KeyboardEventName } from 'react-native';
import { vi } from 'vitest';

/** A keyboard of the size a phone's full keyboard has. */
const KEYBOARD_EVENT: KeyboardEvent = {
    duration: 250,
    easing: 'keyboard',
    endCoordinates: { screenX: 0, screenY: 508, width: 390, height: 336 },
    startCoordinates: { screenX: 0, screenY: 844, width: 390, height: 336 },
    isEventFromThisApp: true,
};

/** What a hook's keyboard subscription looks like to a test. */
interface KeyboardListeners {
    /** Replace `Keyboard.addListener` with the recorder. Call it in `beforeEach`; `vi.restoreAllMocks` undoes it. */
    readonly install: () => void;
    /** Run every listener the hooks gave for `event`. */
    readonly fire: (event: KeyboardEventName) => void;
    /** The events with a listener now (added and not removed), one name per listener. */
    readonly listening: () => readonly KeyboardEventName[];
}

/**
 * A recorder for `Keyboard.addListener`.
 *
 * @sideEffect `install` replaces `Keyboard.addListener` with a spy.
 * @returns The recorder.
 */
export function keyboardListeners(): KeyboardListeners {
    const live: { readonly event: KeyboardEventName; readonly listener: (event: KeyboardEvent) => void }[] = [];

    return {
        install: () => {
            live.length = 0;
            vi.spyOn(Keyboard, 'addListener').mockImplementation((event, listener) => {
                const entry = { event, listener };

                live.push(entry);

                // A hook calls only `remove` on what it gets back, so that is all the stand-in has.
                return {
                    remove: () => {
                        live.splice(live.indexOf(entry), 1);
                    },
                } as EmitterSubscription;
            });
        },
        fire: (event) => {
            live.filter((entry) => entry.event === event).forEach((entry) => {
                entry.listener(KEYBOARD_EVENT);
            });
        },
        listening: () => live.map((entry) => entry.event),
    };
}
