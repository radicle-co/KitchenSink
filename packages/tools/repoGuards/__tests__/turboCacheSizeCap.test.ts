// @vitest-environment node
/**
 * The local turbo cache has a size cap, and every worktree of a clone shares the one capped cache.
 *
 * Turbo evicts nothing by default (`cacheMaxSize` is `"0"`). On 2026-11-16 the main checkout's `.turbo/cache` reached
 * 84 GB in about a day and filled the disk, which stopped every session on the machine.
 *
 * `cacheDir` must stay unset: turbo then shares the main worktree's cache with every linked worktree. An explicit
 * relative path turns that off, so the cap would apply once PER worktree.
 *
 * It reads `turbo.json` because `turbo config` does not print `cacheMaxSize`.
 *
 * DESIGN PATTERN: Specification module over a pure predicate, {@link cacheCapProblems}.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { repoRoot } from './serviceSources.js';
import { withoutTsComments } from './sourceComments.js';

/** The root `turbo.json` keys this guard reads. */
interface CacheConfig {
    readonly cacheDir?: string;
    readonly cacheMaxSize?: string;
}

/**
 * Why a turbo configuration leaves the local cache unbounded.
 *
 * @param config - The parsed root `turbo.json`.
 * @returns One line per problem, empty when the cache is capped once for all worktrees. Pure.
 */
function cacheCapProblems(config: CacheConfig): readonly string[] {
    const amount = /^(\d+(?:\.\d+)?)(?:MB|GB)$/iu.exec(config.cacheMaxSize ?? '')?.[1];

    return [
        ...(Number(amount ?? 0) > 0
            ? []
            : ['cacheMaxSize: set a size above zero in MB or GB, or turbo evicts nothing']),
        ...(config.cacheDir === undefined ? [] : ['cacheDir: leave it unset, or each worktree gets its own cache']),
    ];
}

describe('the local turbo cache', () => {
    it('is capped once for every worktree', () => {
        const source = withoutTsComments(readFileSync(path.join(repoRoot, 'turbo.json'), 'utf8'), 'turbo.json');

        expect(cacheCapProblems(JSON.parse(source) as CacheConfig)).toEqual([]);
    });

    it.each([{}, { cacheMaxSize: '0' }, { cacheMaxSize: '0GB' }, { cacheMaxSize: '10TB' }])(
        'refuses %o as no real cap',
        (config) => {
            expect(cacheCapProblems(config)).toEqual([expect.stringContaining('cacheMaxSize')]);
        },
    );

    it('refuses an explicit cacheDir, which stops worktrees sharing the capped cache', () => {
        expect(cacheCapProblems({ cacheMaxSize: '10GB', cacheDir: '.turbo/cache' })).toEqual([
            expect.stringContaining('cacheDir'),
        ]);
    });
});
