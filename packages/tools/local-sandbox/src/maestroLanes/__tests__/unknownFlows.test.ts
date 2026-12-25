import { describe, expect, it } from 'vitest';

import { unknownFlowIds, unknownFlowRefusal } from '../unknownFlows.js';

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
