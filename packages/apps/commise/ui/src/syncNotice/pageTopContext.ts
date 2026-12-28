/**
 * @module @commise/ui/sync-notice — what the notices above a page do to the page's top edge, on native
 * (`docs/design/offlineNotice.md` §7).
 *
 * While a notice shows, the stack holds the device's top inset and pushes the page down the window, so the page must pad no
 * top of its own, and its keyboard arithmetic must count the push. A window over the page (a sheet, a dialog) starts at the
 * top of the screen whatever the page does, so the readers (`usePageTopInset`, `KeyboardAvoider`) ignore both inside one.
 *
 * Two facts, because the first is known in the render that shows the notice and the second only after layout.
 *
 * @pattern Dependency Injection through a React context — the notice's host provides, the page's frame consumes
 */
import { createContext } from 'react';

/** Whether something above the page holds the top inset. */
export const PageTopTakenContext = createContext(false);

/** How far what is above the page pushes it down the window, in pt. */
export const PageTopOffsetContext = createContext(0);
