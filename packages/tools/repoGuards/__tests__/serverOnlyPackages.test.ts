// @vitest-environment node
/**
 * Repo-wide guard: each package in {@link SERVER_ONLY} is SERVER ONLY. No workspace that reaches a client bundle
 * declares it in `package.json` or imports it from source.
 *
 * ## The failure this catches
 *
 * - `@kitchensink/difference-check` carries Unicode's confusables map (200 kB of data) and the v1 measure. Its answer is
 *   also what earns the "Adapted by you" fact, so a copy that ran in the browser would let a client tell itself the check
 *   passed, and would ship the map to every visitor.
 * - `@kitchensink/wording-fingerprint` carries the Unicode 17 tables of the wording comparison. The phone has no
 *   segmenter, and no client may run the comparison.
 *
 * Both live in their own packages, not in `recipe-core`, because both apps bundle `recipe-core`. Nothing in the toolchain
 * stops a feature package from importing a shared package, so a guard does.
 *
 * ## What "reaches a client bundle" means here
 *
 * The CLOSURE of the two apps' manifests: `@commise/web` and `@commise/mobile`, and every workspace package they declare
 * in `dependencies`, `devDependencies`, `peerDependencies` or `optionalDependencies`, transitively. Dev dependencies are
 * counted on purpose: a guard that trusted the split between runtime and dev fields would miss a package that moves a
 * line from one to the other. The closure is DERIVED from the manifests, never written down, so a new client-side
 * package is covered the day it is declared.
 *
 * ## What it does not prove
 *
 * A path built at runtime and passed to `import()`, and a server package that re-exports one of these to a client by a
 * route this guard does not follow (a wire type is the only such route, and it carries no code).
 *
 * ## Mutation evidence, once per package
 *
 *   1. An import added to a client source, direct or in a second module that another one imports ->
 *      'no workspace that reaches a client bundle imports it' reports it (run seen red, then removed).
 *   2. A `"*"` entry added to a client package's `package.json` -> 'no workspace that reaches a client bundle declares
 *      it' reports it.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { ownerOf } from '@kitchensink/e2e-plan/checkScope';
import { loadWorkspaces } from '@kitchensink/e2e-plan/checkScopeGraph';
import { describe, expect, it } from 'vitest';

import { repoRoot } from './serviceSources.js';
import { isSource, moduleSpecifiers, trackedPackageFiles } from './workspaceSourceScan.js';

/** The packages that must stay on the server. */
const SERVER_ONLY = ['@kitchensink/difference-check', '@kitchensink/wording-fingerprint'] as const;

/** The apps whose bundles reach a person's device. */
const CLIENT_ROOTS = ['@commise/web', '@commise/mobile'] as const;

const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'] as const;

/** A workspace's declared dependencies, by field. */
type Manifest = Partial<Record<(typeof DEPENDENCY_FIELDS)[number], Readonly<Record<string, string>>>>;

/**
 * Every workspace reachable from `roots` through declared dependencies.
 *
 * @param roots - The starting workspaces.
 * @param manifests - Each workspace's manifest by name.
 * @returns The roots and everything they declare, transitively, among the known workspaces.
 */
function closureOf(roots: readonly string[], manifests: ReadonlyMap<string, Manifest>): Set<string> {
    const seen = new Set<string>();
    const pending = [...roots];

    for (let name = pending.pop(); name !== undefined; name = pending.pop()) {
        const manifest = manifests.get(name);

        if (seen.has(name) || manifest === undefined) {
            continue;
        }

        seen.add(name);

        for (const field of DEPENDENCY_FIELDS) {
            pending.push(...Object.keys(manifest[field] ?? {}));
        }
    }

    return seen;
}

/** The names in alphabetical order, so a failure message and a comparison do not depend on the walk order. */
function sorted(names: Iterable<string>): string[] {
    return [...names].sort((left, right) => left.localeCompare(right));
}

describe('closureOf', () => {
    const graph = new Map<string, Manifest>([
        ['app', { dependencies: { ui: '*' }, devDependencies: { tooling: '*' } }],
        ['ui', { peerDependencies: { core: '*' } }],
        ['core', { optionalDependencies: { leaf: '*' } }],
        ['leaf', {}],
        ['tooling', {}],
        ['server', { dependencies: { core: '*' } }],
    ]);

    it('follows every dependency field, transitively, and stops at a package no manifest knows', () => {
        expect(sorted(closureOf(['app'], graph))).toEqual(['app', 'core', 'leaf', 'tooling', 'ui']);
        expect(sorted(closureOf(['app'], new Map([...graph, ['leaf', { dependencies: { npmOnly: '1' } }]])))).toEqual([
            'app',
            'core',
            'leaf',
            'tooling',
            'ui',
        ]);
    });

    it('does not reach a package only a server declares, and survives a cycle', () => {
        expect(closureOf(['app'], graph).has('server')).toBe(false);
        const cycle = new Map<string, Manifest>([
            ['a', { dependencies: { b: '*' } }],
            ['b', { dependencies: { a: '*' } }],
        ]);

        expect(sorted(closureOf(['a'], cycle))).toEqual(['a', 'b']);
    });
});

const WORKSPACES = await loadWorkspaces(repoRoot);
const MANIFESTS = new Map<string, Manifest>(
    WORKSPACES.map((workspace) => [
        workspace.name,
        JSON.parse(readFileSync(join(repoRoot, workspace.dir, 'package.json'), 'utf8')) as Manifest,
    ]),
);
const CLIENT_REACHING = closureOf(CLIENT_ROOTS, MANIFESTS);

describe('the client closure', () => {
    it('scans the closure it claims to: both apps, the design system and the shared recipe package are in it', () => {
        for (const expected of [...CLIENT_ROOTS, '@commise/ui', '@kitchensink/recipe-core']) {
            expect(CLIENT_REACHING.has(expected)).toBe(true);
        }

        expect(CLIENT_REACHING.size).toBeGreaterThan(15);
    });
});

describe.each(SERVER_ONLY)('%s is server only', (serverOnly) => {
    it('exists as a workspace, outside the client closure itself', () => {
        expect(MANIFESTS.has(serverOnly)).toBe(true);
        expect(CLIENT_REACHING.has(serverOnly)).toBe(false);
    });

    it('no workspace that reaches a client bundle declares it', () => {
        const declarers = [...CLIENT_REACHING].filter((name) =>
            DEPENDENCY_FIELDS.some((field) => MANIFESTS.get(name)?.[field]?.[serverOnly] !== undefined),
        );

        expect(sorted(declarers)).toEqual([]);
    });

    it('no workspace that reaches a client bundle imports it', () => {
        const importers = new Set<string>();

        for (const file of trackedPackageFiles().filter(isSource)) {
            const owner = ownerOf(file, WORKSPACES);

            if (owner === undefined || !CLIENT_REACHING.has(owner)) {
                continue;
            }

            if (
                moduleSpecifiers(file, readFileSync(join(repoRoot, file), 'utf8')).some(
                    (name) => name === serverOnly || name.startsWith(`${serverOnly}/`),
                )
            ) {
                importers.add(`${file} (${owner})`);
            }
        }

        expect(sorted(importers)).toEqual([]);
    });
});
