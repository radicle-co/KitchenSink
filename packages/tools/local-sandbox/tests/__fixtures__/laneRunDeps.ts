import path from 'node:path';

import type { LaneChild } from '../../src/maestroLanes/laneProcess.js';
import type { LaneRunDeps } from '../../src/maestroLanes/laneRun.js';

const child: LaneChild = { pid: 0, exit: Promise.resolve(0), running: () => false, stop: () => undefined };

/** Lane-run deps over one passing flow `a`, one identity and no real process, service or lock. */
export function makeLaneRunDeps(
    overrides: Partial<LaneRunDeps> & Pick<LaneRunDeps, 'adapterFor' | 'stateDir' | 'repoRoot'>,
): LaneRunDeps {
    return {
        aborted: () => false,
        runStamp: 'run1',
        lockDir: path.join(overrides.repoRoot, 'locks'),
        baseEnv: {},
        acquireLock: () => Promise.resolve({ holds: () => true, release: () => undefined }),
        selectFlows: () => Promise.resolve({ flows: ['a'], notes: [], owed: [], spine: [] }),
        pack: () => Promise.resolve(['a']),
        identityCap: () => Promise.resolve(1),
        startServices: () => Promise.resolve({ resetLanes: () => Promise.resolve(), stop: () => Promise.resolve() }),
        createRunUsers: () => Promise.resolve(),
        removeRunUsers: () => Promise.resolve(),
        setupLane: () => Promise.resolve(),
        checkScreens: (lanes) =>
            Promise.resolve({
                code: 0,
                results: new Map(lanes.map((lane) => [lane.platform, new Map([['a', 'passed' as const]])])),
            }),
        settleStamp: () => Promise.resolve(),
        spawnLane: () => child,
        recordTextSize: () => undefined,
        recordLocale: () => undefined,
        treeMoved: () => Promise.resolve(undefined),
        staggerMs: 0,
        log: () => undefined,
        ...overrides,
    };
}
