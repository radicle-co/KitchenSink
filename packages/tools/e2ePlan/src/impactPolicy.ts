/**
 * What a changed file means for the tests: the policy that turns "this file changed" into "run those tests".
 *
 * ## The rule that governs every line here
 *
 * Skipping a test that a change needs is the failure that matters; running too many only costs time. So every
 * case this module cannot attribute widens the run, and the only thing that selects ZERO is a short, explicit list
 * of paths that cannot change a test result.
 */
import picomatch from 'picomatch';

import type { Reached } from './reachability.js';
import type { Pick, TierSelection } from './selection.js';

export type TierName = 'web' | 'mobile';

/** What one changed file means. */
export type FileImpact =
    /** It cannot change a test result. */
    | { readonly kind: 'irrelevant' }
    /** It changes the environment every test runs in, which the import graph cannot see. */
    | { readonly kind: 'global'; readonly reason: string }
    /** The import graph reaches no screen and no test from it. */
    | { readonly kind: 'unreached' }
    /**
     * The import graph reaches these, per tier. A tier absent from `tiers` has a graph that holds the file and
     * proves it unaffected, or the file provably belongs to the other platform. A tier in `unattributed` has a graph
     * that does not hold the file and no proof it belongs to the other platform: that tier runs whole.
     */
    | {
          readonly kind: 'reaches';
          readonly tiers: Partial<Record<TierName, Reached>>;
          readonly unattributed?: readonly TierName[];
      };

/**
 * A file that is a test of the code and not part of it. The zero list below holds these ONLY because a guard
 * (`repoGuards`' `e2eZeroList`) cruises the graphs with tests included and fails if any non-test file imports one.
 */
const TEST_FILE = picomatch(['**/__tests__/**', '**/*.test.*', '**/vitest*.config.*'], { dot: true });

/**
 * Whether a path is a unit or integration test file or its configuration.
 *
 * @param path - Repo-relative path.
 * @returns True for a file a vitest run owns.
 */
export const isTestFile = (path: string): boolean => TEST_FILE(path);

/**
 * The zero list: the ONLY paths that select no test.
 *
 * Markdown is prose. The two lane-packing timing tables are data for the runner, not for a screen. The recipe state
 * model's value file is read only by the repo guards and vitest tests (guarded in `repoGuards`' `e2eZeroList`). The generated
 * component and design docs are regenerated beside a source change and read by no screen and no suite (guarded in the
 * same file); only those two folders, not the rest of `docs/generated/`. A vitest test
 * or its config cannot change what a Playwright spec or a Maestro flow does. The repo-wide guards read files and run no
 * screen. Everything else, `docs/` and `specs/` included, can feed a test (a mockup HTML a spec screenshots against, a
 * fixture JSON), so it is not here.
 */
const IRRELEVANT = picomatch(
    [
        '**/*.md',
        'packages/tools/repoGuards/**',
        // Expected run times for lane packing: a changed row has no behavioural effect. Two named files, not a rule for
        // unattributable files. A new spec or flow is still selected by its own file.
        'packages/apps/commise/web/tests/e2e/testDurations.json',
        'packages/apps/commise/mobile/tests/e2e/maestroFlowSeconds.tsv',
        // Named file, not a docs JSON rule. Its readers are guarded in `repoGuards`' `e2eZeroList.test.ts`.
        'docs/architecture/recipeStateModel.json',
        'docs/generated/components/**',
        'docs/generated/design/**',
    ],
    { dot: true },
);

interface Rule {
    readonly matches: (path: string) => boolean;
    readonly reason: string;
}

/** Configuration and root files: they run everything wherever they sit, a folder on the nothing-list included. */
const CONFIG_ANYWHERE: readonly Rule[] = [
    { matches: picomatch('**/turbo.json', { dot: true }), reason: 'turbo configuration' },
    { matches: picomatch('**/playwright.config.*', { dot: true }), reason: 'Playwright configuration' },
    { matches: picomatch('**/.maestro/config.yaml', { dot: true }), reason: 'Maestro configuration' },
    { matches: (path) => !path.includes('/'), reason: 'root configuration' },
];

/** The nothing-list's top-level folders. The reader guard builds its search from these two lists. */
export const NOTHING_FOLDERS = ['docs', 'specs', '.specify', '.claude', 'tooling'] as const;

/** The tool packages on the nothing-list. */
export const NOTHING_TOOL_PACKAGES = ['designArtifact', 'docgen-components', 'recipeStateDoc'] as const;

/**
 * The nothing-list (SELECT-R9): folders nothing the app, its build, the door or the local stack reads, which a guard
 * in repoGuards proves. A change there selects no phone flow. The web tier keeps its own rules. A tool package's
 * manifest stays off it, because the stack reads every manifest; service test and fixture folders match by a whole
 * path segment.
 */
const NOTHING_LIST = picomatch(
    [
        ...NOTHING_FOLDERS.map((folder) => `${folder}/**`),
        `packages/tools/{${NOTHING_TOOL_PACKAGES.join(',')}}/**`,
        'packages/services/*/**/{tests,__tests__,__fixtures__}/**',
    ],
    { dot: true, ignore: ['packages/tools/*/package.json'] },
);

/**
 * The workflow files that reach a device run (SELECT-R13): a door or runner script names them, they build the phone app
 * or run flows, or they call one that does. So are the workflows those call or wait on, whose deploys the flows run
 * against. `repoGuards` derives that set and fails when this list differs either way.
 */
export const DEVICE_WORKFLOWS: readonly string[] = [
    '.github/workflows/_ci-heavy.yml',
    '.github/workflows/_ci.yml',
    '.github/workflows/_mobileAppBuild.yml',
    '.github/workflows/ci-full.yml',
    '.github/workflows/ci-main.yml',
    '.github/workflows/ci-pr.yml',
    '.github/workflows/deployedE2e.yml',
    '.github/workflows/deployedE2eTiers.yml',
    '.github/workflows/deployInfra.yml',
    '.github/workflows/previewDomain.yml',
    '.github/workflows/recipe-loadtest.yml',
    '.github/workflows/sandbox-identity-deploy.yml',
    '.github/workflows/sandboxPreview.yml',
];

const WORKFLOW = picomatch('.github/workflows/*.{yml,yaml}', { dot: true });

/** The kinds of path that run everything because no import graph of an app sees into them. */
const SERVICE_LIKE: readonly Rule[] = [
    {
        matches: picomatch('packages/services/**', { dot: true }),
        reason: 'service source: the specs run against the local stack, and the import graph cannot see into a service',
    },
    {
        matches: picomatch('packages/schemas/**', { dot: true }),
        reason: 'wire schema: the specs run against the local stack, and the import graph cannot see into a service',
    },
    {
        matches: picomatch('packages/clients/**', { dot: true }),
        reason: 'service client: the specs run against the local stack, and the import graph cannot see into a service',
    },
];

const globalFrom = (rules: readonly Rule[], path: string): { kind: 'global'; reason: string } | undefined => {
    const hit = rules.find((rule) => rule.matches(path));

    return hit === undefined ? undefined : { kind: 'global', reason: hit.reason };
};

/**
 * Settles a path from its name alone, if its name settles it. The rules run in a fixed order (SELECT-R9a), so that a
 * narrower rule never wins over a wider one: the zero list and test files, workflows (phone tier only),
 * configuration and root files, the nothing-list (phone tier only), then services, schemas and clients. A path no rule names goes to the import graph.
 *
 * @param path - Repo-relative path.
 * @param tier - Whose answer: the nothing-list narrows the phone tier only.
 * @returns `irrelevant` or `global`, or undefined when only the import graph can say.
 */
export function classifyPath(
    path: string,
    tier: TierName,
): Extract<FileImpact, { kind: 'irrelevant' | 'global' }> | undefined {
    if (IRRELEVANT(path) || TEST_FILE(path)) {
        return { kind: 'irrelevant' };
    }

    // A workflow is not configuration every run reads, so on the phone tier only a declared one runs everything.
    if (tier === 'mobile' && WORKFLOW(path)) {
        return DEVICE_WORKFLOWS.includes(path)
            ? { kind: 'global', reason: 'a workflow that reaches a device run' }
            : { kind: 'irrelevant' };
    }

    return (
        globalFrom(CONFIG_ANYWHERE, path) ??
        (tier === 'mobile' && NOTHING_LIST(path) ? { kind: 'irrelevant' } : globalFrom(SERVICE_LIKE, path))
    );
}

export interface SelectTierInput {
    readonly tier: TierName;
    readonly impacts: ReadonlyMap<string, FileImpact>;
    /** Test id to the screens it passes through. A row of `*` names every screen. */
    readonly coverage: ReadonlyMap<string, ReadonlySet<string>>;
    readonly screens: readonly string[];
    readonly fullSuite: boolean;
}

/** A row of `*` is every screen. */
const rowScreens = (row: ReadonlySet<string>, screens: readonly string[]): ReadonlySet<string> =>
    row.has('*') ? new Set(screens) : row;

/**
 * Decides one tier's selection from what each changed file means.
 *
 * An exhaustive switch over {@link FileImpact}: a new kind of impact is a compile error here, not a quiet gap.
 *
 * @param input - The tier, the impacts, and the coverage table.
 * @returns Everything, with a reason per change that forced it, or the tests that cover what changed.
 */
export function selectTier(input: SelectTierInput): TierSelection {
    if (input.fullSuite) {
        return { kind: 'all', reasons: ['FULL_SUITE=1'] };
    }

    const widening: string[] = [];
    const reasonsFor = new Map<string, string[]>();

    const choose = (id: string, reason: string): void => {
        reasonsFor.set(id, [...(reasonsFor.get(id) ?? []), reason]);
    };

    for (const [file, impact] of [...input.impacts].sort(([a], [b]) => a.localeCompare(b))) {
        switch (impact.kind) {
            case 'irrelevant':
                break;
            case 'global':
                widening.push(`${file}: ${impact.reason}`);
                break;
            case 'unreached':
                widening.push(`${file}: no screen or test imports it, so the import graph cannot say what it affects`);
                break;

            case 'reaches': {
                if (impact.unattributed?.includes(input.tier) === true) {
                    widening.push(
                        `${file}: not in the ${input.tier} import graph, and not provably the other platform's`,
                    );

                    break;
                }

                const reached = impact.tiers[input.tier];

                if (reached === undefined) {
                    break;
                }

                if (reached.roots.length > 0) {
                    widening.push(`${file} reaches ${reached.roots.join(', ')}, which every screen runs through`);
                }

                for (const id of reached.tests) {
                    choose(id, `${file} is part of it`);
                }

                for (const [id, row] of input.coverage) {
                    const shared = [...rowScreens(row, input.screens)].filter((screen) => reached.screens.has(screen));

                    if (shared.length > 0) {
                        choose(id, `${file} reaches ${shared.sort().join(', ')}`);
                    }
                }

                break;
            }

            default: {
                const unhandled: never = impact;

                widening.push(`${file}: an impact the selector does not know (${JSON.stringify(unhandled)})`);
            }
        }
    }

    if (widening.length > 0) {
        return { kind: 'all', reasons: widening };
    }

    const picks: Pick[] = [...reasonsFor]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([id, reasons]) => ({ id, because: reasons.join('; ') }));

    return { kind: 'some', picks };
}
