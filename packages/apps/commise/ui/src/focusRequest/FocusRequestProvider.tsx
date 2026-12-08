'use client';

/**
 * @module @commise/ui/focus-request — provides a screen's focus-request store to the controls beneath it.
 *
 * The nearest provider wins. The server snapshot of a control's selector is `false`, so nothing takes focus in SSR.
 *
 * @componentKind orchestration
 */
import type { FC, ReactNode } from 'react';

import { FocusRequestContext } from './focusRequestContext.js';
import type { FocusRequestStore } from './focusRequestStore.js';

/** Provides `store` to every control below. */
export const FocusRequestProvider: FC<{ readonly store: FocusRequestStore; readonly children: ReactNode }> = ({
    store,
    children,
}) => <FocusRequestContext value={store}>{children}</FocusRequestContext>;
