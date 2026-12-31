import type { GreenStamp, PlanJson } from '@kitchensink/e2e-plan/runPlan';
import { describe, expect, it } from 'vitest';

import { choiceOfPlan, recordedBaseOf, recordedReasonsOf, selectionsOf } from '../plannedChoice.js';

const HEAD = 'c'.repeat(40);
const TREE = 'd'.repeat(40);
const previous: GreenStamp = {
    version: 1,
    platform: 'android',
    branch: 'work',
    tree: TREE,
    head: HEAD,
    owed: [],
    at: '2026-12-27T00:00:00.000Z',
};
const measured: PlanJson['base'] = { kind: 'stamp', tree: TREE, owed: [] };

const plan = (over: Partial<PlanJson> = {}): PlanJson => ({
    web: { kind: 'some', ids: [] },
    mobile: { kind: 'some', ids: ['a'] },
    base: measured,
    treeAtStart: TREE,
    previous,
    warnings: [],
    ...over,
});

describe('choiceOfPlan', () => {
    it('takes the impacted ids, with the stamp start and no reasons', () => {
        expect(choiceOfPlan(plan())).toEqual({
            selection: ['a'],
            planned: { base: measured, previous, reasons: [] },
            start: { planTree: TREE, previous },
        });
    });

    it('takes the whole tier with the reasons the selector gave', () => {
        const choice = choiceOfPlan(plan({ mobile: { kind: 'all', reasons: ['a shared change'] } }));

        expect(choice.selection).toBe('all');
        expect(choice.planned?.reasons).toEqual(['a shared change']);
    });

    it('starts no stamp when the plan has no tree, and names no previous stamp as absent', () => {
        expect(choiceOfPlan(plan({ treeAtStart: null }))).not.toHaveProperty('start');
        expect(choiceOfPlan(plan({ previous: null })).start).toEqual({ planTree: TREE, previous: undefined });
    });
});

describe('selectionsOf', () => {
    it('gives each platform its own selection, and everything to a platform that has none', () => {
        expect(selectionsOf(new Map([['ios', { selection: ['a'] }]]))).toEqual({ android: 'all', ios: ['a'] });
        expect(selectionsOf(new Map([['android', { selection: [] }]]))).toEqual({ android: [], ios: 'all' });
    });
});

describe('what the start line records of a choice', () => {
    it('is the pass record the planner measured from, with its reasons', () => {
        const choice = choiceOfPlan(plan({ mobile: { kind: 'all', reasons: ['r'] } }));

        expect(recordedBaseOf(choice)).toEqual({ kind: 'passRecord', commit: HEAD });
        expect(recordedReasonsOf(choice)).toEqual(['r']);
    });

    it('is no base, with a reason, when the pass record cannot be read back', () => {
        expect(recordedBaseOf(choiceOfPlan(plan({ previous: null })))).toEqual({
            kind: 'none',
            reason: 'the planner named a pass record the door could not read back',
        });
    });

    it('is no base and no reasons when no impact selection was made', () => {
        const none = { kind: 'none', reason: 'no impact selection was made for this run' };

        expect(recordedBaseOf({ selection: ['a'] })).toEqual(none);
        expect(recordedBaseOf(undefined)).toEqual(none);
        expect(recordedReasonsOf(undefined)).toEqual([]);
        expect(recordedReasonsOf({ selection: ['a'] })).toEqual([]);
    });
});
