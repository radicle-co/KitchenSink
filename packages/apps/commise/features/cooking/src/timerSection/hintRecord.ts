/**
 * @module hintRecord — whether this device has shown the first timer's hint. It is about the device, not a cook, so it
 * has no user id.
 *
 * @pattern Repository — one flag behind the device storage port, under one key
 */
import type { ErrorReporter } from '@commise/features-core';
import type { KeptPort } from '@commise/features-recipes/session';

/** The device key. */
export const COOKING_HINT_KEY = 'commise.cookingHint.v1';

/** What the record needs from the app. */
export interface CookingHintRecordDeps {
    readonly port: KeptPort;
    /** Receives a failure with no user content. */
    readonly report: ErrorReporter;
}

/** The record's commands. Neither rejects. */
export interface CookingHintRecord {
    /** Whether the hint was shown. A failed read says yes, so a broken storage never repeats the hint. */
    wasShown(): Promise<boolean>;
    markShown(): Promise<void>;
}

/**
 * Builds the record.
 *
 * @param deps - The storage port and the reporter.
 * @returns The record. It reads and writes the port and reports through `report`.
 * @sideEffect Reads and writes the device key.
 */
export function createCookingHintRecord({ port, report }: CookingHintRecordDeps): CookingHintRecord {
    return {
        wasShown: async () => {
            try {
                return (await port.read(COOKING_HINT_KEY)) !== null;
            } catch (error) {
                report(error, { source: 'cookingHintRecord', step: 'read' });

                return true;
            }
        },
        markShown: async () => {
            const written = await port.write(COOKING_HINT_KEY, '1');

            if (!written.ok) {
                report(written.error, { source: 'cookingHintRecord', step: 'write' });
            }
        },
    };
}
