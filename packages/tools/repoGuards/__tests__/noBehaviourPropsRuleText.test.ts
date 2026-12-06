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
 * ## What it pins, and what it does not
 *
 * It pins only text that is true at the head that merges it: the law, the kind sentence, the exception procedure
 * that exists today, the constitution's 3.0.0 entry and `ENGINEERING_EXCELLENCE.md`'s composition line. It pins no
 * sentence that a later NOPROPS pull request adds or replaces, because a pin that asserts a claim before it is true
 * is a false statement the gate defends.
 *
 * DESIGN PATTERN: Specification module over pure predicates; the document text is read once and every assertion
 * is a verdict over it.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { repoRoot } from './serviceSources.js';

/** A document's text with every whitespace run collapsed, so a re-wrapped line does not change a verdict. */
function collapsed(relativePath: string): string {
    return readFileSync(path.join(repoRoot, relativePath), 'utf8').replace(/\s+/gu, ' ');
}

/** The canonical law sentence. Both `CLAUDE.md` rule 3 and §11.1 carry it verbatim. */
const LAW =
    'No component takes a prop that selects a behaviour or a subtree, and no component takes an element, a component ' +
    'or a render function through a prop: behaviour varies only by composition, in which an orchestration component ' +
    'chooses the right components and nests them as plain `children`.';

/** The kind sentence. Its second sentence is removed by the KINDS pull request, under a recorded test change. */
const KIND =
    'Every component declares its kind with `@componentKind render` or `@componentKind orchestration` as the last tag ' +
    'of the JSDoc directly above it. Until the KINDS PR lands, its docblock also states the layer in words ' +
    '(orchestration or presentational), which is what the current census reads.';

/** The honest status of the law at this head. */
const STATUS = 'Owner law 2026-12-06. Enforced in review until the NOPROPS guard lands.';

/** The exception procedure that exists at this head. The exceptions register arrives later. */
const EXCEPTION =
    'An exception is approved by the owner and recorded in the PR description until the exceptions register lands.';

/** The closed state list, by name. */
const STATE_LIST = '`checked`, `disabled`, `expanded`, `pressed`, `selected`, `busy`, `invalid`, `hidden`';

const CLAUDE_MD = collapsed('CLAUDE.md');
const STANDARDS = collapsed('docs/CODING_STANDARDS.md');
const CONSTITUTION = collapsed('.specify/memory/constitution.md');
const EXCELLENCE = collapsed('docs/engineering/ENGINEERING_EXCELLENCE.md');

/** §11.1 alone, from its heading to the next subsection, so a sentence elsewhere in the file cannot satisfy it. */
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
        ['the kind sentence', KIND],
        ['the status line', STATUS],
        ['the exception procedure', EXCEPTION],
        ['the closed state list', STATE_LIST],
        ['the owner ruling on state props', 'Props like disabled doesn’t change the component behavior'],
        ['the owner ruling on children', 'Children allowed, props banned'],
        ['the render kind definition', 'A render component holds no data, route or auth hook'],
        ['the orchestration kind definition', 'does at least one of: nests our components with element children'],
        ['orchestration may branch', '**Orchestration branching**'],
        ['the styled exemption', 'A `styled()` binding is render by construction and takes no tag.'],
    ])('carries %s', (_label, text) => {
        expect(SECTION_11_1).toContain(text);
    });

    it('claims no gate that does not exist yet', () => {
        expect(SECTION_11_1).not.toContain('noBehaviourPropsBaseline');
        expect(SECTION_11_1).not.toContain('noBehaviourPropsExceptions');
        expect(SECTION_11_1).not.toContain('The guard checks');
    });
});

describe('CLAUDE.md rule 3', () => {
    it.each([
        ['the law sentence', LAW],
        ['the kind sentence', KIND],
        ['the status line', STATUS],
        ['the pointer to §11.1', 'the line, the examples and the exceptions are in `docs/CODING_STANDARDS.md` §11.1'],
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
        ['the 3.0.0 version', '**Version**: 3.0.0'],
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
