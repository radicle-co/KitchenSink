import * as Sentry from '@sentry/nestjs';
import { vi } from 'vitest';

/** The reports the service's own tracker start would send, each as its whole text. */
export interface CapturedReports {
    readonly events: readonly string[];
    readonly transactions: readonly string[];
    readonly logs: readonly string[];
    /** Close the tracker and restore the environment. @sideEffect Closes the global client. */
    readonly close: () => Promise<void>;
}

/**
 * Start the tracker with the service's own options and keep what it would send instead of sending it.
 *
 * @returns The reports, filled as they are sent.
 * @sideEffect Stubs the environment, loads `instrument.ts` and replaces the transport's `send`.
 */
export async function captureReports(): Promise<CapturedReports> {
    vi.stubEnv('SENTRY_DSN', 'https://public@example.invalid/1');
    vi.stubEnv('SENTRY_TRACES_SAMPLE_RATE', '1');
    await import('../instrument.js');

    const transport = Sentry.getClient()?.getTransport();

    if (transport === undefined) {
        throw new Error('the tracker did not start');
    }

    const events: string[] = [];
    const transactions: string[] = [];
    const logs: string[] = [];

    transport.send = (envelope) => {
        for (const [header, payload] of envelope[1]) {
            if (header.type === 'event') {
                events.push(JSON.stringify(payload));
            } else if (header.type === 'transaction') {
                transactions.push(JSON.stringify(payload));
            } else if (header.type === 'log') {
                logs.push(JSON.stringify(payload));
            }
        }

        return Promise.resolve({});
    };

    return {
        events,
        transactions,
        logs,
        close: async () => {
            await Sentry.close(2_000);
            vi.unstubAllEnvs();
        },
    };
}
