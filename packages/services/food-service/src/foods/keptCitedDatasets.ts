/**
 * @module foods/keptCitedDatasets — see {@link KeptCitedDatasets}.
 */
import { LRUCache, type Perf } from 'lru-cache';

import type { CitedSourcesDao } from './dao/citedSources.dao.js';
import type { CitedDataset } from './domain/citedSources.js';

/** How long one read answers for. */
const KEPT_MS = 60_000;

/** The one entry's key. */
const KEY = 'cited';

/**
 * The cited-dataset read, kept for a minute. The data sources list needs no sign-in, and a new
 * query string misses the network's cache, so without this a flood of them would read the database once each. The list
 * changes only with a seed.
 *
 * One entry, and callers that ask at the same moment share one read. A failed read is not kept.
 *
 * @pattern Proxy — a caching stand-in with the one method the service uses on the Repository
 */
export class KeptCitedDatasets implements Pick<CitedSourcesDao, 'listCitedDatasets'> {
    private readonly kept: LRUCache<typeof KEY, CitedDataset[]>;

    /**
     * @param reads - The read to keep.
     * @param clock - The time source (default: the process's); a test passes its own.
     */
    public constructor(reads: Pick<CitedSourcesDao, 'listCitedDatasets'>, clock: Perf = performance) {
        this.kept = new LRUCache<typeof KEY, CitedDataset[]>({
            max: 1,
            ttl: KEPT_MS,
            // Read the clock at each look, never a time the library kept from an earlier one.
            ttlResolution: 0,
            perf: clock,
            fetchMethod: async () => reads.listCitedDatasets(),
        });
    }

    /**
     * @returns The cited datasets, at most a minute old.
     * @throws Whatever the read throws, unchanged.
     * @sideEffect Reads the database when nothing kept is fresh.
     */
    public async listCitedDatasets(): Promise<CitedDataset[]> {
        return this.kept.forceFetch(KEY);
    }
}
