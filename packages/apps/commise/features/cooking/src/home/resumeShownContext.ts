/**
 * @module resumeShownContext — whether Home is on the screen. A browser draws only the page it shows, so the default is
 * `true`; the phone's host fills it, because a tab keeps Home mounted behind another screen.
 *
 * @pattern Dependency Injection through a React context
 */
import { createContext } from 'react';

export const ResumeShownContext = createContext(true);
