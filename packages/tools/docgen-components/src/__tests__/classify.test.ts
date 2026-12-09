/**
 * The CLASSIFICATION layer — what the docblock SAYS, never what the code looks like.
 */
import { describe, expect, it } from 'vitest';

import { ComponentKindTagError, componentKindOf, isComponentKindTagError, patternsFrom } from '../classify.js';

const tag = (text: string) => ({ name: 'componentKind', text });

describe('componentKindOf', () => {
    it.each([
        ['render', 'render'],
        ['orchestration', 'orchestration'],
    ] as const)('reads `@componentKind %s` as %s', (value, expected) => {
        expect(componentKindOf([{ name: 'pattern', text: 'Adapter' }, tag(value)])).toBe(expected);
    });

    // Silence is "not yet declared", never a guess: the NOPROPS guard (later) is what fails an untagged unit.
    it('answers null when the block carries no kind tag', () => {
        expect(componentKindOf([])).toBeNull();
        expect(componentKindOf([{ name: 'pattern', text: 'Adapter' }])).toBeNull();
    });

    it.each([
        ['an unknown value', [tag('presentational')]],
        ['trailing text on the value', [tag('render but also fetches')]],
        ['prose on the next line, which the parser keeps in the tag', [tag('render\nSome prose below the tag.')]],
        ['an empty value', [tag('')]],
        ['the value in another case', [tag('Render')]],
        ['two kind tags', [tag('render'), tag('orchestration')]],
        ['the same kind twice', [tag('render'), tag('render')]],
    ])('refuses %s', (_label, tags) => {
        expect(() => componentKindOf(tags)).toThrow(ComponentKindTagError);
    });

    // The guard is a reader of the same function, so the message must be what an author can act on.
    it('names the tag and the allowed values in its refusal', () => {
        expect(() => componentKindOf([tag('presentational')])).toThrow(/@componentKind.*render.*orchestration/su);
    });

    it('is a typed error with a guard that tells it from any other', () => {
        try {
            componentKindOf([tag('x')]);
        } catch (error) {
            expect(isComponentKindTagError(error)).toBe(true);
            expect(isComponentKindTagError(new Error('x'))).toBe(false);
        }

        expect.hasAssertions();
    });
});

describe('patternsFrom', () => {
    it('collects distinct `@pattern` tags across every leaf, sorted', () => {
        expect(
            patternsFrom([
                [
                    { name: 'pattern', text: 'Adapter' },
                    { name: 'module', text: 'x' },
                ],
                [{ name: 'pattern', text: 'Adapter' }],
                [{ name: 'pattern', text: 'Registry' }],
            ]),
        ).toEqual(['Adapter', 'Registry']);
    });

    // Prose matching was rejected: "Provider", "Command" and "State" occur constantly in ordinary sentences
    // about React, and matching them manufactures a pattern register nobody wrote.
    it('ignores pattern names that merely appear in prose', () => {
        expect(patternsFrom([[{ name: 'module', text: 'wraps the Provider and issues a Command' }]])).toEqual([]);
    });

    it('ignores an empty tag, so `@pattern` with no name is not a pattern called ""', () => {
        expect(patternsFrom([[{ name: 'pattern', text: '' }]])).toEqual([]);
    });
});
