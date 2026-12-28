/**
 * @module @commise/ui/testing/modal-close-event — the events React Native hands a Modal's `onRequestClose` and
 * `onShow`, for a suite that raises Android Back or the window's show itself (react-native-web raises neither).
 *
 * It lacks only `target` and `currentTarget`, which are native element handles no test can make; the design system's
 * hosts read neither.
 */
import type { NativeSyntheticEvent } from 'react-native';

export const MODAL_CLOSE_EVENT = {
    nativeEvent: undefined,
    bubbles: false,
    cancelable: false,
    defaultPrevented: false,
    eventPhase: 0,
    isTrusted: true,
    preventDefault: () => undefined,
    isDefaultPrevented: () => false,
    stopPropagation: () => undefined,
    isPropagationStopped: () => false,
    persist: () => undefined,
    timeStamp: 0,
    type: 'requestClose',
} as NativeSyntheticEvent<unknown>;

/** The event a Modal's `onShow` receives: the close event with the `show` type. */
export const MODAL_SHOW_EVENT: NativeSyntheticEvent<unknown> = { ...MODAL_CLOSE_EVENT, type: 'show' };
