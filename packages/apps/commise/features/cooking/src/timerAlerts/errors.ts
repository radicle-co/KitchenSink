/** Which call to the phone failed, or `run` for an error of our own inside a run. */
export type AlertFailure =
    'permission' | 'ask' | 'openSettings' | 'list' | 'set' | 'cancel' | 'dismissAll' | 'removeAll' | 'run';

/**
 * A call to the phone failed. It carries a code and never the library's own error, which can hold the words of an alert
 * (plan 0020, KTD9).
 */
export class TimerAlertError extends Error {
    public readonly code: AlertFailure;

    constructor(code: AlertFailure) {
        super(`The timer alert call "${code}" failed.`);
        this.name = 'TimerAlertError';
        this.code = code;
        Object.setPrototypeOf(this, TimerAlertError.prototype);
    }
}

/** Type guard for {@link TimerAlertError}. */
export const isTimerAlertError = (error: unknown): error is TimerAlertError => error instanceof TimerAlertError;
