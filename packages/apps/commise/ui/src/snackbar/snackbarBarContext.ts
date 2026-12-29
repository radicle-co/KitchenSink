/**
 * @module @commise/ui/snackbar — where the native snackbar stands: the drawn bar's frame in the window, published by
 * the `SnackbarHost` so a scroller can make room above it (plan 0014, #642).
 *
 * @pattern Dependency Injection through a React context — the host provides a measured box, the field reveal consumes it
 */
import { createContext } from 'react';

import type { CoverRect } from './snackbarCover.js';

/** The bar's frame; `null` when none shows, while an open window draws it, and outside a host. */
export const SnackbarBarContext = createContext<CoverRect | null>(null);
