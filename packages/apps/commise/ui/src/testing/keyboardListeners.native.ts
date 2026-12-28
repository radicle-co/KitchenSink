/**
 * @module @commise/ui/testing/keyboard-listeners — a test's way to hear which keyboard events a hook subscribes to, and
 * to fire them.
 *
 * react-native-web's `Keyboard` never sends an event, so a test replaces `addListener` with a recorder, fires an event
 * by name, and reads which events were subscribed to and removed.
 *
 * @pattern Test Double (Spy) — records `Keyboard.addListener` and hands the test the listeners it was given
 */
import { Keyboard, type EmitterSubscription } from 'react-native';
import { vi } from 'vitest';

/** What a hook's keyboard subscription looks like to a test. */
export interface KeyboardListeners {
    /** Replace `Keyboard.addListener` with the recorder. Call it in `beforeEach`; `vi.restoreAllMocks` undoes it. */
    readonly install: () => void;
    /** Run the listener the hook gave for `event`, if it gave one. */
    readonly fire: (event: string) => void;
    /** The events with a listener now (added and not removed). */
    readonly listening: () => readonly string[];
}

/**
 * A recorder for `Keyboard.addListener`.
 *
 * @sideEffect `install` replaces `Keyboard.addListener` with a spy.
 * @returns The recorder.
 */
export function keyboardListeners(): KeyboardListeners {
    const live = new Map<string, () => void>();

    return {
        install: () => {
            live.clear();
            // shortcut: the recorder takes any event name and a bare listener, so the typed overloads of `addListener`
            // do not fit; the cast says the recorder stands in for that one method.
            vi.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, listener: () => void) => {
                live.set(event, listener);

                // A hook calls only `remove` on what it gets back, so that is all the stand-in has.
                return {
                    remove: () => {
                        live.delete(event);
                    },
                } as EmitterSubscription;
            }) as typeof Keyboard.addListener);
        },
        fire: (event) => {
            live.get(event)?.();
        },
        listening: () => [...live.keys()],
    };
}
