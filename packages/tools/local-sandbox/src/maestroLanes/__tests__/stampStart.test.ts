import { readFileSync } from 'node:fs';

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

describe('the door hands stampStartOf the gate verdict, not a constant', () => {
    it('reads `verdict.kind` at the call site in bin/maestroLanes.ts', () => {
        const bin = readFileSync(new URL('../../../bin/maestroLanes.ts', import.meta.url), 'utf8');

        expect(bin).toMatch(/stampStartOf\(verdict\.kind,/u);
    });
});
