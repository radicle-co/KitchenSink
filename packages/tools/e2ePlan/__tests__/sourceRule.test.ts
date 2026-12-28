/**
 * The planner's half of the source rule (SELECT-R13): when the only reason to run every flow is a source file the
 * graph cannot place, the plan also says what to run if the app's bundle holds none of those files. The lane door
 * decides which applies.
 */
import { describe, expect, it } from 'vitest';

import { planChange, type TierModel } from '../src/planChange.js';
import type { Reached } from '../src/reachability.js';

const APP = 'packages/apps/commise/mobile/src';
const ORPHAN = `${APP}/orphan.ts`;
const SCREEN = `${APP}/screen.ts`;
const SHARED = 'packages/apps/commise/mobile/src/webOnlyToTheGraph.ts';
const ROOT = `${APP}/root.ts`;
const ASSET = `${APP}/picture.png`;
const SERVICE = 'packages/services/identity/src/a.ts';

const reached = (screens: readonly string[]): Reached => ({
    screens: new Set(screens),
    tests: new Set(),
    roots: [],
});

const tier = (
    name: TierModel['name'],
    reach: Readonly<Record<string, Reached>>,
    problems: string[] = [],
): TierModel => ({
    name,
    screens: ['/a'],
    tests: ['a'],
    coverage: new Map([['a', new Set(['/a'])]]),
    reachFile: (file) => reach[file],
    belongsToOtherPlatform: () => false,
    shippingImportersOf: () => [],
    problems,
});

const plan = (files: readonly string[], problems: string[] = []) =>
    planChange(
        files,
        () =>
            Promise.resolve({
                web: tier('web', { [SHARED]: reached(['/a']) }),
                mobile: tier(
                    'mobile',
                    { [SCREEN]: reached(['/a']), [ROOT]: { ...reached([]), roots: ['the app entry'] } },
                    problems,
                ),
                serviceDirs: ['packages/services/identity'],
                isTestSupport: () => false,
                isBundleCandidate: (file) => file.startsWith(`${APP}/`) && file.endsWith('.ts'),
            }),
        { fullSuite: false },
    );

describe('a plan whose only reason for every flow is a file the graph cannot place', () => {
    it('keeps every flow, and offers the rest of the change if the bundle holds none of those files', async () => {
        const result = await plan([ORPHAN, SCREEN]);

        expect(result.mobile.kind).toBe('all');
        expect(result.unbundled).toEqual({
            files: [ORPHAN],
            mobile: { kind: 'some', picks: [expect.objectContaining({ id: 'a' })] },
        });
    });

    it('asks the bundle about a file only the web graph holds', async () => {
        expect((await plan([SHARED, ORPHAN])).unbundled?.files).toEqual(
            [ORPHAN, SHARED].sort((a, b) => a.localeCompare(b)),
        );
    });

    it.each([
        ['a file the phone graph holds and that reaches every screen', [ORPHAN, ROOT]],
        ['another file that is not a source file', [ORPHAN, ASSET]],
        ['a service file', [ORPHAN, SERVICE]],
        ['a root file', [ORPHAN, 'package.json']],
    ])('offers nothing with %s', async (_case, files) => {
        expect((await plan(files)).unbundled).toBeUndefined();
    });

    it('offers nothing when the graph has a blind spot', async () => {
        expect((await plan([ORPHAN], ['unresolved import'])).unbundled).toBeUndefined();
    });

    it('offers nothing when the phone tier already narrowed', async () => {
        expect((await plan([SCREEN])).unbundled).toBeUndefined();
    });
});
