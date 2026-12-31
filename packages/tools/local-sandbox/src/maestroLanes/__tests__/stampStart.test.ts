import { describe, expect, it } from 'vitest';

import type { StampStart } from '@kitchensink/e2e-plan/stampRun';

import { stampStartOf } from '../stampStart.js';

const START: StampStart = { planTree: 'tree', previous: undefined };

describe('stampStartOf: a diagnosis run never writes a pass record', () => {
    it('keeps the planner start for a ready run', () => {
        expect(stampStartOf('ready', START)).toBe(START);
    });

    it('drops the start for a diagnosis run, whatever the run earned', () => {
        expect(stampStartOf('diagnosis', START)).toBeUndefined();
    });

    it('has no start when the planner gave none', () => {
        expect(stampStartOf('ready', undefined)).toBeUndefined();
    });
});
