/** @module timerAlertsContext — the process's one reconciler, for the screens. `null` where the app has none. */
import { createContext } from 'react';

import type { TimerAlerts } from './createTimerAlerts.js';

export const TimerAlertsContext = createContext<TimerAlerts | null>(null);
