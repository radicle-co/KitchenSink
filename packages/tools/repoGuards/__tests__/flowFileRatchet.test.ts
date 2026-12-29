// @vitest-environment node
/**
 * The flow-file check (MPOLICY-R7d): a flow's texts come from the message catalogue, the seed or what it types itself,
 * it holds no count or date of its own, and it scrolls through the shared step. Out-of-date flows were the largest
 * kind of Maestro failure.
 *
 * A tap text that could match two elements cannot be decided from files, so it is printed as SUSPECT and never fails.
 */
import { describe, expect, it } from 'vitest';
import { parseAllDocuments } from 'yaml';

import { catalogueOf, checkFlow, loadCatalogue, type Catalogue } from './flowFileRatchet.js';
import { committedFlowFiles, FLOW_ROOT, REPO_ROOT } from './maestroFlowYaml.js';

const catalogue: Catalogue = catalogueOf([
    'New collection',
    'New collection',
    'New collection sheet',
    'Done · {count} added',
    '{name}, {visibility}',
    'This cannot be undone.',
    'iPhone 15 case',
    'Lamb',
    'Copied from {owner}',
    'Lamb chops',
    'Saved {when}',
]);

const check = (yaml: string, file = `${FLOW_ROOT}/a.yaml`) =>
    checkFlow(
        file,
        parseAllDocuments(yaml).map((document) => document.toJS() as unknown),
        catalogue,
    );

describe('checkFlow', () => {
    it.each([
        ['a catalogue text', "- tapOn: 'New collection sheet'"],
        ['a text a placeholder fills', "- assertVisible: 'Done · .* added'"],
        ['a regex over a catalogue text', "- assertVisible: '.*cannot be undone.*'"],
        ['inline flags before the text', "- assertVisible: '(?s).*cannot be undone.*'"],
        ['a digit class in place of a count', "- assertVisible: '\\d+ added.*|Done · \\d+ added'"],
        ['a value a placeholder holds', "- tapOn: 'Copied from Ana'"],
        ['a seed variable', "- tapOn: '${E2E_RECIPE_LAMB}${E2E_ROW_SUFFIX}'"],
        ['a digit the catalogue holds', "- assertVisible: 'iPhone 15 case'"],
        ['a text the flow typed', "- inputText: 'Maestro box'\n- assertVisible: 'Maestro box.*'"],
        ['an id selector', "- tapOn:\n      id: 'dialogFooter'"],
    ])('passes %s', (_label, yaml) => {
        expect(check(yaml).counted).toEqual([]);
    });

    it.each([
        ['a text nothing holds', "- tapOn: 'Collektion'"],
        ['a text only a near-empty template would cover', "- tapOn: 'Anything, at all'"],
        ['a count of its own', "- assertVisible: 'Done · 2 added'"],
        ['a date of its own', "- assertVisible: 'Saved 2026-12-28'"],
        ['an unknown anchor', "- tapOn:\n      text: 'Lamb'\n      below: 'Nowhere'"],
        ['an unknown wait', "- extendedWaitUntil:\n      visible: 'Nowhere'"],
        ['an unknown condition', "- runFlow:\n      when:\n          visible: 'Nowhere'\n      commands: []"],
        ['an unknown shared-step target', "- runFlow:\n      file: x.yaml\n      env:\n          TARGET: 'Nowhere'"],
        ['a bare scroll', "- scrollUntilVisible:\n      element: 'Lamb'"],
    ])('counts %s', (_label, yaml) => {
        expect(check(yaml).counted).toHaveLength(1);
    });

    it('lets only the shared steps scroll bare', () => {
        const scroll = "- scrollUntilVisible:\n      element: 'Lamb'";

        expect(check(scroll, `${FLOW_ROOT}/recipes/common/a.yaml`).counted).toEqual([]);
        expect(check(scroll, `${FLOW_ROOT}/recipes/a.yaml`).counted).toHaveLength(1);
    });

    it.each([
        ['two catalogue entries', "- tapOn: 'New collection'", 'matches 2 catalogue entries'],
        ['the start of another', "- tapOn: 'Lamb'", 'starts another catalogue entry'],
    ])('suspects a tap text that matches %s, and does not count it for that', (_label, yaml, why) => {
        expect(check(yaml).suspects).toEqual([expect.stringContaining(why)]);
        expect(check(yaml).counted).toEqual([]);
    });

    it('refuses an empty catalogue', () => {
        expect(() => catalogueOf([])).toThrow(/empty/u);
    });
});

describe('the committed flows', () => {
    it('are read against a catalogue built from the tree', () => {
        const real = loadCatalogue(REPO_ROOT);

        expect(real.entries.length).toBeGreaterThan(500);
        expect(committedFlowFiles().length).toBeGreaterThan(50);
    });
});
