// @vitest-environment node
/**
 * The NOPROPS law is written in four places, and the four must say the same thing.
 *
 * ## Why this gate exists
 *
 * The owner's rulings of 2026-12-06 (no prop selects a behaviour, no prop carries a component, every component is a
 * render or an orchestration component) are absolute law. The words an agent reads are `CLAUDE.md` rule 3 and
 * `docs/CODING_STANDARDS.md` §11.1. They are copied by hand, and two hand-kept copies drift. This gate holds the
 * canonical sentences as constants and asserts that every place that must carry them still does, so changing the
 * rule's words is a reviewed test change.
 *
 * This pins sentences, so it fails when a word drifts between the copies and never because a rule is wrong: it
 * guards the copies, not the rule.
 *
 * It also pins that the six `react-hooks` rules named in the R3 table are on at `error` in the resolved lint
 * configuration, because the table names them as the checkers and a disabled rule would make it false.
 *
 * DESIGN PATTERN: Specification module over pure predicates; the document text is read once and every assertion
 * is a verdict over it.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { repoRoot } from './serviceSources.js';

/** @sideEffect Reads one repository file from disk. */
function readWithWhitespaceCollapsed(relativePath: string): string {
    return readFileSync(path.join(repoRoot, relativePath), 'utf8').replace(/\s+/gu, ' ');
}

const LAW =
    'No component takes a prop that selects a behaviour or a subtree, and no component takes an element, a component ' +
    'or a render function through a prop: behaviour varies only by composition, in which an orchestration component ' +
    'chooses the right components and nests them as plain `children`.';

const KIND =
    'Every component declares its kind with `@componentKind render` or `@componentKind orchestration` as the last tag ' +
    'of the JSDoc directly above it.';

/** The sentence KINDS removed: it told authors to keep the layer word beside the tag until the census read tags. */
const KIND_TRANSITION = 'Until the KINDS PR lands';

/** What §11.2 says about undeclared components once the generator reads the tag (rev 5, PR 3 row). */
const CENSUS_CLAIM =
    'except a `styled()` binding, which is render by construction. Undeclared components on main are counted by the ' +
    'census, which only falls';

/** The owner's added sentence on named places (2026-12-31). */
const NAMED_PLACE = 'A named place that is filled by nesting a part inside it is allowed, and is the required form.';

const STATUS = 'Owner law 2026-12-06. Enforced in review until the NOPROPS guard lands.';

const EXCEPTION =
    'An exception is approved by the owner and recorded in the PR description until the exceptions register lands.';

const STATE_LIST =
    "`checked`, `disabled`, `expanded`, `pressed`, `selected`, `busy`, `invalid`, `hidden` (boolean; `checked` may be `'mixed'`), " +
    '`open` with `onOpenChange`, `value` with its change handler.';

const CLAUDE_MD = readWithWhitespaceCollapsed('CLAUDE.md');
const STANDARDS = readWithWhitespaceCollapsed('docs/CODING_STANDARDS.md');
const CONSTITUTION = readWithWhitespaceCollapsed('.specify/memory/constitution.md');
const EXCELLENCE = readWithWhitespaceCollapsed('docs/engineering/ENGINEERING_EXCELLENCE.md');

const SECTION_11_1 = ((): string => {
    const start = STANDARDS.indexOf('### ⛔ 11.1 No prop selects a behaviour');
    const end = STANDARDS.indexOf('### 11.2 ');

    return start === -1 || end === -1 || end < start ? '' : STANDARDS.slice(start, end);
})();

describe('CODING_STANDARDS §11.1', () => {
    it('is the NOPROPS section, not the old boolean-flag one', () => {
        expect(SECTION_11_1).not.toBe('');
        expect(SECTION_11_1).not.toContain('Legitimate boolean props');
        expect(STANDARDS).not.toContain('### 11.1 No Boolean Flag Props');
    });

    it.each([
        ['the law sentence', LAW],
        ['the named-place sentence', NAMED_PLACE],
        ['the kind sentence', KIND],
        ['the status line', STATUS],
        ['the exception procedure', EXCEPTION],
        ['the closed state list', STATE_LIST],
        ['the owner ruling on state props', 'Props like disabled doesn’t change the component behavior'],
        ['the owner ruling on children', 'Children allowed, props banned'],
        ['the render kind definition', 'A render component holds no data, route or auth hook'],
        ['the orchestration kind definition', 'does at least one of: nests our components with element children'],
        ['orchestration may branch', '**Orchestration branching**'],
        [
            'the banned list first clause',
            '**Banned:** `kind`, `mode`, `isOwner`, `isEditing` or any other prop not on the state list that reaches a condition choosing a subtree or a handler;',
        ],
        [
            'the role ban and its attribution',
            'because state belongs in `accessibilityState`; that rule is the quality engineer\'s (2026-12-06), stricter than the owner\'s "state props allowed", and is not an owner ruling.',
        ],
        ['the styled exemption', 'A `styled()` binding is render by construction and takes no tag.'],
    ])('carries %s', (_label, text) => {
        expect(SECTION_11_1).toContain(text);
    });

    it('claims no gate that does not exist yet', () => {
        expect(SECTION_11_1).not.toContain('noBehaviourPropsBaseline');
        expect(SECTION_11_1).not.toContain('noBehaviourPropsExceptions');
        expect(SECTION_11_1).not.toContain('The guard checks');
        expect(SECTION_11_1).not.toContain('What the gate proves');
        expect(SECTION_11_1).not.toContain('noBehaviourPropsTree');
        expect(CLAUDE_MD).not.toContain('noBehaviourPropsTree');
        expect(CONSTITUTION).not.toContain('noBehaviourPropsTree');
    });
});

const R3_HEADING = '### ⛔ Every style keeps its own rules (absolute law)';

const R3_SECTION = ((): string => {
    const start = STANDARDS.indexOf(R3_HEADING);
    const end = STANDARDS.indexOf('## 3. Folder Structure');

    return start === -1 || end === -1 || end < start ? '' : STANDARDS.slice(start, end);
})();

/** The six `react-hooks` rules the R3 table names as checkers. */
const R3_HOOK_RULES = [
    'purity',
    'globals',
    'immutability',
    'set-state-in-render',
    'refs',
    'static-components',
] as const;

describe('CODING_STANDARDS every style keeps its own rules (R3)', () => {
    it('sits after "Impure Function Isolation" and before section 3', () => {
        const isolation = STANDARDS.indexOf('### Impure Function Isolation');

        expect(isolation).toBeGreaterThan(-1);
        expect(STANDARDS.indexOf(R3_HEADING)).toBeGreaterThan(isolation);
        expect(R3_SECTION).not.toBe('');
    });

    it.each([
        ['the owner answer', 'We can mix styles - I.e. have functional and OO in a module or package'],
        [
            'the rule',
            'Mixing styles is allowed: one module or package may hold functional and object-oriented code. Code that breaks the style it belongs to is banned.',
        ],
        ['the functional bullet', 'A "dirty" function presented as pure is the violation.'],
        ['the object-oriented bullet', 'no class is a mutable bag that callers reach into.'],
        ['the reactive bullet', 'state is replaced, never mutated in place; side effects live in handlers or effects.'],
        ['the other-styles bullet', "is held to that style's own rules in the same way."],
        [
            'the purity row',
            '| Render and hooks call no clock or random source | `react-hooks/purity` (components and hooks only) |',
        ],
        ['the globals row', '| Render and hooks write no global | `react-hooks/globals` (components and hooks only) |'],
        [
            'the hidden-input review row',
            '| Render and hooks read no other hidden changing input (environment, a mutable module variable) | review item |',
        ],
        ['the subscription review row', '| No subscription, fetch or mutation during render | review item |'],
        [
            'the status line',
            'Owner law 2026-12-06. Checked by the tools in the table; every other row is enforced in review.',
        ],
    ])('carries %s', (_label, text) => {
        expect(R3_SECTION).toContain(text);
    });

    it('names no rule as checking more than it checks', () => {
        expect(R3_SECTION).not.toContain('`react-hooks/purity`, `react-hooks/globals`');
        expect(R3_SECTION).not.toContain('no clock, random or hidden input');
    });

    it.each(R3_HOOK_RULES)('has react-hooks/%s at error in the resolved lint configuration', async (rule) => {
        const uiRoot = path.join(repoRoot, 'packages/apps/commise/ui');
        const config = z
            .object({ rules: z.record(z.string(), z.unknown()) })
            .parse(await new ESLint({ cwd: uiRoot }).calculateConfigForFile(path.join(uiRoot, 'src/sheet/Sheet.tsx')));

        expect(config.rules[`react-hooks/${rule}`]).toEqual([2]);
    });
});

describe('the errata', () => {
    it('shows a Sheet example that type-checks and no SheetWindow', () => {
        expect(SECTION_11_1).toContain(
            '<Sheet open={open} onOpenChange={setOpen} title={title} closeLabel={closeLabel} size="content">{form}</Sheet>',
        );
        expect(SECTION_11_1).not.toContain('SheetWindow');
    });

    it('limits the item 3 branches to a data prop', () => {
        expect(SECTION_11_1).toContain('Those are the only branches a render component takes on a data prop.');
        expect(SECTION_11_1).not.toContain('takes on a prop.');
    });

    it('points section 10 at 11.1 and drops its soft boolean-flag line', () => {
        expect(STANDARDS).toContain(
            'React components follow §11.1: no prop selects a behaviour, and no prop carries a component.',
        );
        expect(STANDARDS).not.toContain('MUST NOT use boolean flag props to switch between fundamentally');
    });

    it('drops "slots" from the composition line of ENGINEERING_EXCELLENCE', () => {
        expect(EXCELLENCE).toContain(
            'Pass children (compound parts nested as `children`) rather than growing a prop list with booleans',
        );
        expect(EXCELLENCE).not.toContain('Pass children and slots');
    });
});

describe('CLAUDE.md rule 3', () => {
    it.each([
        ['the law sentence', LAW],
        ['the kind sentence', KIND],
        ['the status line', STATUS],
        ['the pointer to §11.1', 'the line, the examples and the exceptions are in `docs/CODING_STANDARDS.md` §11.1'],
        [
            'the R3 sentence',
            'Mixing styles is allowed, but code that breaks the style it belongs to is banned (owner law 2026-12-06): a function presented as pure has no side effect, a class\'s state changes only through its own methods, and render is pure; `docs/CODING_STANDARDS.md` "Every style keeps its own rules" names what checks each rule.',
        ],
        ['the render purity requirement', 'Render components are pure `props → JSX`'],
    ])('carries %s', (_label, text) => {
        expect(CLAUDE_MD).toContain(text);
    });

    it('no longer lets a mode prop select a render component in the orchestration layer', () => {
        expect(CLAUDE_MD).not.toContain('a boolean/mode prop that switches _behavior_');
    });
});

describe('the constitution', () => {
    it.each([
        ['the current version', '**Version**: 3.1.0'],
        ['the named-place sentence', NAMED_PLACE],
        ['the MINOR sync entry', 'Version change: 3.0.0 → 3.1.0 (MINOR'],
        ['the migration issue', 'Migration plan: issue #623.'],
        ['the review-only status', 'Enforced in review until the NOPROPS guard lands.'],
        ['the MAJOR sync entry', 'Version change: 2.2.0 → 3.0.0 (MAJOR'],
        ['the owner ruling that triggered it', 'Orchestrational - composition, composition, composition.'],
        [
            'the Principle IX(c) bullet',
            '**No prop selects behaviour, in any layer, and no prop carries a component** (absolute law, owner rulings ' +
                '2026-12-06; CODING_STANDARDS §11.1).',
        ],
    ])('carries %s', (_label, text) => {
        expect(CONSTITUTION).toContain(text);
    });

    it('drops the old permission for a mode prop in the orchestration layer', () => {
        expect(CONSTITUTION).not.toContain('A boolean or mode prop that switches BEHAVIOUR belongs');
        expect(CONSTITUTION).not.toContain('**Version**: 2.2.0');
    });
});

describe('ENGINEERING_EXCELLENCE', () => {
    it('states the two kinds and never both', () => {
        expect(EXCELLENCE).toContain(
            'Every component is a render component or an orchestration component, never both (`docs/CODING_STANDARDS.md` §11.1)',
        );
        expect(EXCELLENCE).not.toContain('Keep components either presentational or container, not both');
    });
});

// TEST-CHANGE (KINDS): the transition sentence is gone, and §11.2 now states the census claim that is true at
// this head.
describe('the kind declaration after the KINDS PR', () => {
    const SECTION_11_2 = STANDARDS.slice(STANDARDS.indexOf('### 11.2 '));

    it.each([
        ['CODING_STANDARDS', STANDARDS],
        ['CLAUDE.md', CLAUDE_MD],
    ])('%s no longer tells authors to keep the layer word beside the tag', (_name, text) => {
        expect(text).not.toContain(KIND_TRANSITION);
    });

    it('states the census claim in §11.2, with no figure from the generated catalogue beside it', () => {
        expect(SECTION_11_2).toContain(CENSUS_CLAIM);
        expect(SECTION_11_2).toContain('Module-local components are checked from NOPROPS T4.');
        expect(SECTION_11_2).not.toContain('129 components stating no layer');
        expect(SECTION_11_2).not.toContain('`classifiedComponents`');
        expect(CLAUDE_MD).not.toContain('`classifiedComponents`');
    });
});
