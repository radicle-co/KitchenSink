/**
 * Whether this process makes the fingerprints that the stored ones were made with (ADR-0115). It checks the golden set
 * at start and keeps the answer. A process that answers `differs` stores no fingerprint.
 */
import { Logger } from '@nestjs/common';
import {
    FINGERPRINT_CHECK_FAILED_METRIC,
    PUBLIC_VERSION_NAMESPACE,
} from '@kitchensink/recipe-core/public-version/event-names';
import { goldenMismatches } from '@kitchensink/wording-fingerprint/golden-set';
import { UNICODE_VERSION } from '@kitchensink/wording-fingerprint/unicode-version';

import { buildStageCountMetricLine, resolveMetricStage } from '../../common/emfMetricLine.js';

/**
 * `differs`: a golden row gives another result, or the check did not run or failed. `unicodeDiffers`: every row matches
 * and only the engine's Unicode version is another one.
 */
export type FingerprintReadinessState = 'ready' | 'differs' | 'unicodeDiffers';

/** What the check reads of the process. */
export interface FingerprintProbe {
    readonly mismatches: () => readonly string[];
    readonly unicodeVersion: string | undefined;
}

const THIS_PROCESS: FingerprintProbe = {
    mismatches: () => goldenMismatches(),
    unicodeVersion: process.versions.unicode,
};

/** The engine says `17.0` and the tables `17.0.0`, so the major and minor parts are compared. */
function majorMinor(version: string): string {
    return version.split('.').slice(0, 2).join('.');
}

export class FingerprintReadiness {
    private readonly logger = new Logger(FingerprintReadiness.name);
    private current: FingerprintReadinessState = 'differs';

    /**
     * @param probe - What to check (defaults to this process).
     * @param emit - The metric line sink (defaults to `console.log`).
     * @param stage - The metric's `Stage` dimension.
     */
    public constructor(
        private readonly probe: FingerprintProbe = THIS_PROCESS,
        private readonly emit: (line: string) => void = console.log,
        private readonly stage: string = resolveMetricStage(),
    ) {}

    public get state(): FingerprintReadinessState {
        return this.current;
    }

    /**
     * Run the check and keep its answer. It never throws: the service starts whatever it finds. Neither a mismatch nor an
     * error's message is logged, because both can hold text.
     *
     * @sideEffect Writes one log line and one metric line when the answer is not `ready`.
     */
    public check(): void {
        this.current = this.answer();

        if (this.current === 'ready') {
            return;
        }

        this.logger.error(`Fingerprint check failed: ${this.current}`);
        this.emit(
            buildStageCountMetricLine({
                namespace: PUBLIC_VERSION_NAMESPACE,
                metricName: FINGERPRINT_CHECK_FAILED_METRIC,
                stage: this.stage,
            }),
        );
    }

    private answer(): FingerprintReadinessState {
        try {
            if (this.probe.mismatches().length > 0) {
                return 'differs';
            }
        } catch {
            // A check that did not run is not a mismatch, and the operator must see which it was.
            this.logger.error('Fingerprint check did not run');

            return 'differs';
        }

        const { unicodeVersion } = this.probe;

        return unicodeVersion !== undefined && majorMinor(unicodeVersion) === majorMinor(UNICODE_VERSION)
            ? 'ready'
            : 'unicodeDiffers';
    }
}
