/**
 * @module resumeOfflineContext — whether the device has no network, which the app reads and the host hands in.
 *
 * @pattern Dependency Injection through a React context
 */
import { createContext } from 'react';

export const ResumeOfflineContext = createContext(false);
