/**
 * Every flow a locale may run exists. `flowsAllowedUnder` names flows by id, and an id no flow answers to is, at the
 * door, an unknown selection that runs the WHOLE suite (issue #662): under `--locale en-DE` that is a run of every flow
 * with the wrong date form. The list is read from `flowsAllowedUnder`, never copied, and each id must name a committed
 * flow file that the runner's FLOW_PLAN lists.
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { DEVICE_LOCALES } from '../localeValues.js';
import { flowsAllowedUnder } from '../lanePlanning.js';

const MOBILE = fileURLToPath(new URL('../../../../../apps/commise/mobile/', import.meta.url));
const RUNNER = readFileSync(`${MOBILE}tests/e2e/runMaestroFlows.sh`, 'utf8');
const PLANNED = RUNNER.split('\n').map((line) => line.trim());

const allowed = DEVICE_LOCALES.flatMap((locale) => flowsAllowedUnder(locale) ?? []);

describe('the flows a locale may run', () => {
    it('is not empty, so the rows below prove something', () => {
        expect(allowed.length).toBeGreaterThan(0);
    });

    it.each(allowed)('%s is a flow file that exists', (id) => {
        expect(existsSync(`${MOBILE}.maestro/${id}.yaml`)).toBe(true);
    });

    it.each(allowed)('%s is in the runner’s FLOW_PLAN, so a run that names it plans one flow', (id) => {
        expect(PLANNED.some((line) => line.endsWith(`:${id}`) || line.endsWith(`:${id}"`))).toBe(true);
    });
});
