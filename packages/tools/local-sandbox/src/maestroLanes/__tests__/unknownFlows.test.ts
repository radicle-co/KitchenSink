import { describe, expect, it, vi } from 'vitest';

import { refusalForUnknownFlows, unknownFlowIds, unknownFlowRefusal } from '../unknownFlows.js';

describe('unknownFlowIds: the named flows the runner has no row for', () => {
    const known = ['recipes/sourceStatementPaidSite', 'recipes/a'];

    it('names every unknown id, in the order given, and none of the known ones', () => {
        expect(unknownFlowIds(['zzz', 'recipes/a', 'sourceStatementPaidSite'], known)).toEqual([
            'zzz',
            'sourceStatementPaidSite',
        ]);
    });

    it('is empty when every named id is known', () => {
        expect(unknownFlowIds(['recipes/a'], known)).toEqual([]);
    });

    it('matches a whole id, not a prefix or a suffix', () => {
        expect(unknownFlowIds(['recipes/', 'a'], known)).toEqual(['recipes/', 'a']);
    });
});

describe('unknownFlowRefusal: the line a person reads', () => {
    it('lists every unknown id and says to use the full flow id', () => {
        const line = unknownFlowRefusal(['zzz', 'yyy']);

        expect(line).toContain('zzz, yyy');
        expect(line).toContain('full flow id');
        expect(line).toContain('Nothing was started');
    });
});

describe('refusalForUnknownFlows: the door refuses an unknown named id and nothing else', () => {
    const known = () => ['recipes/a', 'recipes/b'];

    it('says nothing for a run whose named flows are all known', () => {
        expect(refusalForUnknownFlows(['recipes/a', 'recipes/b'], known)).toBeUndefined();
    });

    it('refuses a named list holding an unknown id, with the refusal line', () => {
        // Written out, so a change to the line a person reads is a change to this test.
        expect(refusalForUnknownFlows(['recipes/a', 'zzz'], known)).toBe(
            'maestro:lanes: no such flow: zzz. Use the full flow id without a .yaml suffix, such as ' +
                'recipes/sourceStatementPaidSite. Nothing was started.',
        );
    });

    it.each(['all', 'changed'] as const)('says nothing for `%s`, and never reads the runner plan', (selection) => {
        const reads = vi.fn(known);

        expect(refusalForUnknownFlows(selection, reads)).toBeUndefined();
        expect(reads).not.toHaveBeenCalled();
    });
});
