'use client';

/**
 * @module useIsTwoColumn — whether the web window is wide enough for the ingredients column beside the step (L2 and
 * L3). The browser answers `TWO_COLUMN.webQuery`, in em, and the hook follows it live. It does not choose the layout:
 * CSS does, so the first paint is right even when the screen arrives in the server HTML. The screen uses it only to
 * close an open sheet when the band changes. The server render and the hydration pass read narrow.
 */
import { useMediaQuery } from '@commise/ui/media-query';

import { TWO_COLUMN } from './cookingLayout.js';

/**
 * @returns Whether the ingredients are a column beside the step, following the window live.
 * @sideEffect Subscribes to the browser's media query.
 */
export function useIsTwoColumn(): boolean {
    return useMediaQuery(TWO_COLUMN.webQuery);
}
