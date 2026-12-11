// @vitest-environment node
/**
 * LOCALEDOOR R9a: `recipes/versions.yaml` asserts the date and the relative time of a version row in the form that
 * matches the run's `DEVICE_LOCALE`. The two branches read the flow's own patterns and conditions, never a copy, so a
 * pattern edited in the flow is the pattern tested here.
 *
 * What it can fail on: a branch that accepts the other form, a condition pair that covers a value twice or not at all,
 * and a locale-sensitive assert left outside a branch.
 *
 * The UK strings are what CLDR en-GB prints in Node's ICU (the stand-in until the device run shows Hermes' own output,
 * AE9). The US strings are the ones recorded from the device runs of #631.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { FLOW_ROOT, REPO_ROOT, isRecord, parseFlow, textOf } from './maestroFlowYaml.js';

const FLOW = join(REPO_ROOT, FLOW_ROOT, 'recipes/versions.yaml');

/** The flow's steps: its last YAML document, which must be a list. */
const stepsOf = (file: string, source: string): readonly unknown[] => {
    const steps = parseFlow(file, source).at(-1);

    if (!Array.isArray(steps)) {
        throw new Error(`${file} holds no list of steps`);
    }

    return steps;
};

const steps = (): readonly unknown[] => stepsOf(FLOW, readFileSync(FLOW, 'utf8'));

const assertText = (step: unknown): string | undefined => (isRecord(step) ? textOf(step['assertVisible']) : undefined);

const branches = (): readonly { readonly when: string; readonly patterns: readonly string[] }[] =>
    steps().flatMap((step) => {
        const run = isRecord(step) ? step['runFlow'] : undefined;
        const when = isRecord(run) && isRecord(run['when']) ? run['when']['true'] : undefined;

        if (typeof when !== 'string' || !when.includes('DEVICE_LOCALE')) {
            return [];
        }

        const commands: readonly unknown[] = isRecord(run) && Array.isArray(run['commands']) ? run['commands'] : [];

        return [{ when, patterns: commands.flatMap((inner) => assertText(inner) ?? []) }];
    });

const IS_REGION = /^typeof DEVICE_LOCALE !== 'undefined' && DEVICE_LOCALE == '([^']+)'$/u;
const IS_NOT_REGION = /^typeof DEVICE_LOCALE === 'undefined' \|\| DEVICE_LOCALE != '([^']+)'$/u;

/**
 * Whether a branch's `${...}` condition holds for a value (`undefined` is a run with no DEVICE_LOCALE at all). The two
 * shapes the flow uses are read, never evaluated: any other shape throws, so a new form fails this test until it is
 * taught here.
 */
const holds = (when: string, value: string | undefined): boolean => {
    const condition = when.replace(/^\$\{|\}$/gu, '');
    const region = IS_REGION.exec(condition)?.[1];

    if (region !== undefined) {
        return value === region;
    }

    const other = IS_NOT_REGION.exec(condition)?.[1];

    if (other !== undefined) {
        return value !== other;
    }

    throw new Error(`versions.yaml uses a DEVICE_LOCALE condition shape this test does not read: ${condition}`);
};

/** Maestro matches an assert's regex against the whole text of the element. */
const matches = (pattern: string, text: string): boolean => new RegExp(`^(?:${pattern})$`, 'u').test(text);

const US_DATES = ['Dec 8, 2026, 2:30 PM', 'Dec 8, 2026 at 2:30 PM', 'Sep 21, 2026, 11:05 AM'];
const UK_DATES = ['8 Dec 2026, 14:30', '8 Dec 2026 at 14:30', '21 Sept 2026, 09:05'];
const RELATIVE = ['Version 3 · Edited now', 'Version 3 · Edited 1 minute ago', 'Version 2 · Edited 12 minutes ago'];

const branchFor = (value: string | undefined) => {
    const found = branches().filter((branch) => holds(branch.when, value));

    expect(found).toHaveLength(1);
    const only = found.at(0);

    if (only === undefined) {
        throw new Error(`no versions.yaml branch holds for DEVICE_LOCALE=${String(value)}`);
    }

    return only;
};

/** The date pattern of the branch that runs for a value: the first assert in it. */
const datePattern = (value: string | undefined): string => {
    const date = branchFor(value).patterns.at(0);

    if (date === undefined) {
        throw new Error(`the branch for DEVICE_LOCALE=${String(value)} asserts no date`);
    }

    return date;
};

describe('versions.yaml branches its locale-sensitive asserts on DEVICE_LOCALE', () => {
    it.each([['en-GB'], ['en-US'], ['default'], ['de-DE'], ['']])('runs exactly one branch for %j', (value) => {
        expect(branchFor(value).patterns.length).toBeGreaterThan(0);
    });

    it('runs exactly one branch when DEVICE_LOCALE is not set at all, and it is the US one', () => {
        expect(branchFor(undefined)).toEqual(branchFor('en-US'));
        expect(branchFor('en-GB')).not.toEqual(branchFor('en-US'));
    });

    it('the en-GB branch accepts every UK date and rejects every US one', () => {
        const date = datePattern('en-GB');

        expect(UK_DATES.every((text) => matches(date, text))).toBe(true);
        expect(US_DATES.some((text) => matches(date, text))).toBe(false);
    });

    it('the other branch accepts every US date and rejects every UK one', () => {
        const date = datePattern('en-US');

        expect(US_DATES.every((text) => matches(date, text))).toBe(true);
        expect(UK_DATES.some((text) => matches(date, text))).toBe(false);
    });

    it.each([['en-GB'], ['en-US']])('the %s branch keeps the relative-time assert on the version row', (value) => {
        const relative = branchFor(value)
            .patterns.filter((pattern) => pattern.includes('Edited'))
            .at(0);

        if (relative === undefined) {
            throw new Error(`the ${value} branch keeps no relative-time assert`);
        }

        expect(RELATIVE.every((text) => matches(relative, text))).toBe(true);
    });

    it('throws on a flow that does not parse or holds no step list, so a broken flow cannot read as "no branches"', () => {
        expect(() => stepsOf('broken.yaml', 'appId: [unclosed')).toThrow(/does not parse/u);
        expect(() => stepsOf('notAList.yaml', 'appId: x')).toThrow(/holds no list of steps/u);
    });

    it('leaves no locale-sensitive assert outside a branch', () => {
        const sensitive = /\[AP\]M|ago|\[0-9\]\{4\}|Edited/u;
        const outside = steps().flatMap((step) => {
            const text = assertText(step);

            return text !== undefined && sensitive.test(text) ? [text] : [];
        });

        expect(outside).toEqual([]);
    });
});
