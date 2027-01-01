/**
 * @module webEntry — the web entry of cooking mode: the names a route adapter imports through `./web`.
 */
export { CookingNoticeSlot } from './CookingNoticeSlot.js';
export { CookingScreen } from './CookingScreen.js';
export { cookingReadSourceOf, useCookingRead, type CookingReadSource } from './cookingRead.js';
export type { CookingScreenProps } from './cookingViewProps.js';
export { createAlarmSound } from './timer/createAlarmSound.js';
export { createCookingHintRecord } from './timerSection/hintRecord.js';
export type { CookingHintRecord } from './timerSection/hintRecord.js';
export { createOneTabAlarmSound } from './timer/oneTabAlarmSound.js';
export { TimerProvider, type TimerProviderProps } from './timer/TimerProvider.js';
export { useCookingTimers, type CookingTimers } from './timer/useCookingTimers.js';
