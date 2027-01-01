import type { ResumeTimerView } from '../resumeTimerView.js';

/** A running, named timer of two. */
export const makeTimerView = (over: Partial<ResumeTimerView> = {}): ResumeTimerView => ({
    time: '43 min',
    name: 'Roast',
    note: undefined,
    count: '2 timers',
    nameBelow: false,
    spoken: 'Roast, 43 minutes left. 2 timers',
    paused: false,
    fraction: 0.5,
    fill: 'progressFill',
    ...over,
});
