import type { PublicVersionJobPath, PublicVersionJobState } from '@kitchensink/recipe-core/public-version/job-expiry';

import type { EmfMetric } from '../common/metrics.js';
import type { ExpiryQueryable } from '../parsing/parseJobExpiry.js';
import type { ImportPurgePool } from './importPurge.js';

export interface ExpiredJob {
    readonly id: string;
    readonly path: PublicVersionJobPath;
    readonly import_item_import_id: string | null;
    readonly import_item_ordinal: number | null;
    readonly private_recipe_id: string | null;
    readonly overdue_seconds: number | string;
}

export function expiryWrite(
    _from: PublicVersionJobState,
    _to: PublicVersionJobState,
    holderAttempts: number | undefined,
): { attempts: number | undefined; isFinal: boolean } {
    return { attempts: holderAttempts, isFinal: false };
}

export function isPublicVersionSweepError(_error: unknown): boolean {
    return false;
}

export async function readExpiredJobs(_db: ExpiryQueryable): Promise<ExpiredJob[]> {
    return Promise.resolve([]);
}

export async function runPublicVersionSweep(_deps: {
    readonly pool: ImportPurgePool;
    readonly stage: string;
    readonly emit: (metric: EmfMetric) => void;
    readonly clock?: () => number;
}): Promise<void> {
    return Promise.resolve();
}
