/**
 * @module @commise/ui/focus-request — the context a `FocusRequestProvider` fills. A control with a `focusId` and no
 *     provider above it asks nothing and is asked nothing.
 *
 * @pattern Dependency Injection through a React context — the screen provides its store, a control reads it, and
 *     neither imports the other
 */
import { createContext } from 'react';

import type { FocusRequestStore } from './focusRequestStore.js';

/** The screen's store, or `null` outside a provider. */
export const FocusRequestContext = createContext<FocusRequestStore | null>(null);
