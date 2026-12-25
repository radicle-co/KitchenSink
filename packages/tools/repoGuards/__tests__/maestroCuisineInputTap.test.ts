/**
 * `chooseCuisine.yaml` taps the Cuisine INPUT on iOS, never the heading above it.
 *
 * On iOS the accessibility tree holds three nodes named "Cuisine": the heading (twice, a node and its child with the
 * same
 * bounds) and the input, last. Maestro counts the same-bounds pair once, so the input is the SECOND match (index 1).
 * They sit at [16,99][386,139] twice and [17,268][385,331] at the largest text, and at [16,403][386,423] twice and
 * [17,473][385,519] at default text (device reading, 2026-12-14). A bare `tapOn: 'Cuisine'` takes the topmost match,
 * the
 * heading, so the typed 'Ital' went nowhere and `tapOn: 'Italian'` failed (sourceStatementPaidSite at the largest text,
 * ~16 flows share the step). `Filters.index` sorts by y, then x, so the iOS tap names index 1 (`index: 2` gave "Element
 * not found" on device). Android's tree has no such duplicate and keeps the bare tap.
 *
 * Mutation: a bare iOS tap, a different index, or an index on the Android tap each turn a case red.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { FLOW_ROOT, REPO_ROOT, commandLists, isRecord, parseFlow } from './maestroFlowYaml.js';

const FILE = 'chooseCuisine.yaml';
const INPUT_INDEX = 1;

/** The `tapOn: 'Cuisine'` selectors of each platform block of the step. */
const cuisineTaps = (): Readonly<Record<string, readonly unknown[]>> => {
    const steps = parseFlow(FILE, readFileSync(join(REPO_ROOT, FLOW_ROOT, 'recipes', 'common', FILE), 'utf8')).at(-1);
    const byPlatform: Record<string, unknown[]> = { iOS: [], Android: [], any: [] };

    const list: readonly unknown[] = Array.isArray(steps) ? steps : [];

    for (const step of list) {
        const run = isRecord(step) ? step['runFlow'] : undefined;
        const when = isRecord(run) ? run['when'] : undefined;
        const platform = isRecord(when) && typeof when['platform'] === 'string' ? when['platform'] : 'any';
        const taps = [...commandLists(isRecord(run) ? run['commands'] : [step])].flatMap((commands) =>
            commands.flatMap((command) => {
                const tap = isRecord(command) ? command['tapOn'] : undefined;
                const text = isRecord(tap) ? tap['text'] : tap;

                return text === 'Cuisine' ? [tap] : [];
            }),
        );

        expect(Object.keys(byPlatform), `the platform ${platform} is a known bucket`).toContain(platform);
        byPlatform[platform].push(...taps);
    }

    return byPlatform;
};

describe('chooseCuisine taps the Cuisine input', () => {
    it('taps the second Cuisine match on iOS, once', () => {
        const { iOS } = cuisineTaps();

        expect(iOS).toHaveLength(1);
        expect(isRecord(iOS[0]) && iOS[0]['index']).toBe(INPUT_INDEX);
    });

    it('keeps the bare tap on Android, once, and has no tap outside a platform block', () => {
        const { Android, any } = cuisineTaps();

        expect(Android).toEqual(['Cuisine']);
        expect(any).toEqual([]);
    });
});
