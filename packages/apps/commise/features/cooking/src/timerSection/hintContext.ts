/**
 * @module hintContext — how the timer section gets the device's hint record. The app root builds it and `TimerProvider`
 * hands it down.
 *
 * @pattern Null Object + Dependency Injection through a React context — the default says the hint was shown and writes
 *     nothing, so a tree with no provider shows none
 */
import { createContext, useContext } from 'react';

import type { CookingHintRecord } from './hintRecord.js';

/** The record with no storage behind it. */
export const NULL_COOKING_HINT: CookingHintRecord = {
    wasShown: () => Promise.resolve(true),
    markShown: () => Promise.resolve(),
};

/** The device's hint record. The default is the empty one. */
export const CookingHintContext = createContext<CookingHintRecord>(NULL_COOKING_HINT);

/** The hint record of the session: the provided one, else `NULL_COOKING_HINT`. */
export function useCookingHint(): CookingHintRecord {
    return useContext(CookingHintContext);
}
