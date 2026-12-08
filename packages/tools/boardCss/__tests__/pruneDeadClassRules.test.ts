/**
 * The pruner removes the rules a board cannot draw. Each case writes the board's CSS and the CSS that must remain; the
 * board around the `<style>` is the same in both, so a byte outside the removed span cannot change unseen.
 */
import { describe, expect, it } from 'vitest';

import { deadClassSelectors } from '../src/deadClassSelectors.js';
import { pruneBoard, pruneDeadClassRules } from '../src/pruneDeadClassRules.js';

import { makeBoard } from './__fixtures__/makeBoard.js';

const BODY = '<i class="used u2"></i>';

/** The pruned board for this CSS, and the board the pruner must produce from it. */
function pruning(css: string, expected: string): { readonly got: string; readonly want: string } {
    return {
        got: pruneDeadClassRules(makeBoard({ css, body: BODY })),
        want: makeBoard({ css: expected, body: BODY }),
    };
}

function expectPruned(css: string, expected: string): void {
    const { got, want } = pruning(css, expected);

    expect(got).toBe(want);
}

describe('removing a rule', () => {
    it('removes a rule that names a dead class, with its line', () => {
        expectPruned('\n.used{a:b}\n.ghost{c:d}\n.u2{e:f}\n', '\n.used{a:b}\n.u2{e:f}\n');
    });

    it('removes only the dead item of a selector list, first, middle and last', () => {
        expectPruned('.ghost, .used{a:b}', '.used{a:b}');
        expectPruned('.used, .ghost, .u2{a:b}', '.used, .u2{a:b}');
        expectPruned('.used, .ghost{a:b}', '.used{a:b}');
        expectPruned('.ghost, .shade, .used{a:b}', '.used{a:b}');
    });

    it('removes a descendant, a compound, a pseudo-class and a pseudo-element selector on a dead class', () => {
        expectPruned('.used .ghost{a:b}', '');
        expectPruned('.used.ghost{a:b}', '');
        expectPruned('.ghost:hover{a:b}', '');
        expectPruned('.used .ghost::after{a:b}', '');
    });

    it('keeps a :not() on a dead class and reports the class', () => {
        const css = '.used:not(.ghost){a:b}';

        expectPruned(css, css);
        expect(deadClassSelectors(pruneDeadClassRules(makeBoard({ css, body: BODY })))).toEqual(['ghost']);
    });

    it('removes a :is, :where or :has whose every item needs a dead class, and keeps one with a live item', () => {
        expectPruned(':is(.ghost){a:b}', '');
        expectPruned('.used:where(.ghost){a:b}', '');
        expectPruned(':is(.ghost, .shade){a:b}', '');
        expectPruned('.used:has(.ghost){a:b}', '');
        expectPruned(':is(.used, .ghost){a:b}', ':is(.used, .ghost){a:b}');
        expectPruned(':is(.ghost, :not(.shade)){a:b}', ':is(.ghost, :not(.shade)){a:b}');
    });
});

describe('conditional at-rules', () => {
    it('removes a media, container or supports block the prune emptied, nested too', () => {
        expectPruned('@media (min-width:600px){\n.ghost{a:b}\n}', '');
        expectPruned('@container (min-width:600px){.ghost{a:b}}', '');
        expectPruned('@supports (display:grid){@media (min-width:600px){.ghost{a:b}}}', '');
    });

    it('keeps the live rules of a block it only partly emptied', () => {
        expectPruned('@media (min-width:600px){.ghost{a:b}.used{c:d}}', '@media (min-width:600px){.used{c:d}}');
    });

    it('keeps a block that was already empty', () => {
        expectPruned('@media (min-width:600px){}', '@media (min-width:600px){}');
    });

    it('never removes @layer, and never touches @keyframes, @font-face or @import', () => {
        expectPruned('@layer base{.ghost{a:b}}', '@layer base{}');
        expectPruned('@layer a, b;', '@layer a, b;');
        expectPruned('@keyframes spin{0%{opacity:0}}', '@keyframes spin{0%{opacity:0}}');
        expectPruned('@font-face{font-family:x;src:url(x.woff)}', '@font-face{font-family:x;src:url(x.woff)}');
        expectPruned('@import url(x.css);', '@import url(x.css);');
    });
});

describe('what is not a class selector', () => {
    it('leaves an attribute selector and a content string alone, and removes the dead rule beside them', () => {
        const live = '[class~=ghost]{a:b}\n.used::after{content:".ghost"}\n';

        expectPruned(`${live}.ghost{c:d}\n`, live);
    });

    it('reads an escaped class name as the class the element carries', () => {
        const html = makeBoard({ css: '.md\\:flex{a:b}\n.ghost{c:d}\n', body: '<i class="md:flex"></i>' });

        expect(pruneDeadClassRules(html)).toBe(
            makeBoard({ css: '.md\\:flex{a:b}\n', body: '<i class="md:flex"></i>' }),
        );
        expect(deadClassSelectors(html)).toEqual(['ghost']);
    });
});

describe('comments', () => {
    it('keeps a comment above a removed rule and removes one inside it', () => {
        expectPruned('/* keep */\n.ghost{a:b}\n', '/* keep */\n');
        expectPruned('.ghost{/* inside */a:b}', '');
    });
});

describe('where the cuts fall', () => {
    it('removes two separate runs from one list', () => {
        expectPruned('.ghost, .used, .shade, .u2{a:b}', '.used, .u2{a:b}');
        expectPruned('.ghost, .used, .shade{a:b}', '.used{a:b}');
    });

    it('removes a rule that shares its line, and leaves its neighbour', () => {
        expectPruned('.ghost{a:b}.used{c:d}', '.used{c:d}');
        expectPruned('.used{a:b}.ghost{c:d}', '.used{a:b}');
    });

    it('counts the selectors removed from an @media block and from a :has() rule', () => {
        const css = '@media (x){.ghost{a:b}.shade, .used{c:d}}\n.used:has(.ghost){a:b}\n';

        expect(pruneBoard(makeBoard({ css, body: BODY })).removed).toBe(3);
    });
});

describe('the rest of the board', () => {
    it('prunes every <style>, a <template> one too, and leaves the HTML byte for byte', () => {
        const html = [
            '<style>.ghost{a:b}.used{c:d}</style>',
            '<p class="used u2">  text  </p>',
            '<template><style>.shade{a:b}.u2{c:d}</style></template>',
        ].join('\n');

        expect(pruneDeadClassRules(html)).toBe(
            [
                '<style>.used{c:d}</style>',
                '<p class="used u2">  text  </p>',
                '<template><style>.u2{c:d}</style></template>',
            ].join('\n'),
        );
    });

    it('keeps a class that only a script names, and removes one that is only visible text', () => {
        const html = makeBoard({ css: '.byScript{a:b}\n.word{a:b}\n', body: '<p>word</p>', script: 'x("byScript")' });

        expect(pruneDeadClassRules(html)).toBe(
            makeBoard({ css: '.byScript{a:b}\n', body: '<p>word</p>', script: 'x("byScript")' }),
        );
    });

    it('keeps an escaped class that a script sets by its full name', () => {
        const parts = { css: '.md\\:flex{a:b}\n.ghost{c:d}\n', body: '<i></i>', script: "el.classList.add('md:flex')" };

        expect(pruneDeadClassRules(makeBoard(parts))).toBe(makeBoard({ ...parts, css: '.md\\:flex{a:b}\n' }));
    });

    it('leaves a <style> whose source differs from its text, and still reports its dead class', () => {
        const html = '<svg><style>.ghost{content:"&amp;"}</style></svg><i class="used"></i>';

        expect(pruneDeadClassRules(html)).toBe(html);
        expect(deadClassSelectors(pruneDeadClassRules(html))).toEqual(['ghost']);
    });

    it('leaves a <style> with CRLF line ends alone, and still reports its dead class', () => {
        const html = '<style>.ghost{a:b}\r\n.used{c:d}\r\n</style><i class="used"></i>';

        expect(pruneDeadClassRules(html)).toBe(html);
        expect(deadClassSelectors(html)).toEqual(['ghost']);
    });

    it('counts the selectors it removed', () => {
        const css = '.ghost, .used{a:b}\n.shade{a:b}\n.u2{a:b}\n';

        expect(pruneBoard(makeBoard({ css, body: BODY })).removed).toBe(2);
    });
});

describe('for every input', () => {
    const inputs: readonly (readonly [css: string, residue: readonly string[]])[] = [
        ['.used{a:b}\n.ghost{a:b}\n', []],
        ['.used:not(.ghost), .ghost, .used .shade{a:b}', ['ghost']],
        ['@media (x){.ghost{a:b}}\n@media (y){.used{a:b}.ghost{c:d}}', []],
        [':is(.ghost, .used) .ghost, .u2{a:b}', []],
        ['.used:has(:not(.ghost)){a:b}\n.ghost:not(.used){a:b}', ['ghost']],
    ];

    it.each(inputs)('is idempotent: %s', (css) => {
        const once = pruneDeadClassRules(makeBoard({ css, body: BODY }));

        expect(pruneDeadClassRules(once)).toBe(once);
    });

    it.each(inputs)('leaves exactly the classes it keeps a selector for: %s', (css, residue) => {
        expect(deadClassSelectors(pruneDeadClassRules(makeBoard({ css, body: BODY })))).toEqual(residue);
    });
});

describe('what the cut may take with it', () => {
    it('keeps a live rule that shares its line with a dead one, after a line break', () => {
        expectPruned('\n.ghost{a:b} .used{c:d}\n', '\n .used{c:d}\n');
    });

    it('takes the whole line of an indented dead last rule, up to the closing tag', () => {
        expect(pruneDeadClassRules('<style>\n.used{a:b}\n  .ghost{a:b}</style>\n<i class="used"></i>')).toBe(
            '<style>\n.used{a:b}\n</style>\n<i class="used"></i>',
        );
    });

    it('leaves an at-rule the pruner does not edit alone, and still removes the dead rule after it', () => {
        expectPruned(
            '@font-face{font-family:x;src:url(x.woff)}\n.ghost{a:b}\n',
            '@font-face{font-family:x;src:url(x.woff)}\n',
        );
        expectPruned('@import url(x.css);\n.ghost{a:b}\n', '@import url(x.css);\n');
    });

    it('keeps an empty conditional block that sits beside a dead rule', () => {
        expectPruned('@media (x){}\n.ghost{a:b}\n', '@media (x){}\n');
    });

    it('leaves a rule whose selector cannot be parsed, and still removes the dead rule before it', () => {
        expect(pruneDeadClassRules('<style>.ghost{a:b}\n.x!{c:d}\n</style><i class="used"></i>')).toBe(
            '<style>\n.x!{c:d}\n</style><i class="used"></i>',
        );
    });

    it('leaves a <style> that holds an element beside its text, and still reports its dead class', () => {
        const html = '<svg><style>.ghost{a:b}<rect/></style></svg><i class="used"></i>';

        expect(pruneDeadClassRules(html)).toBe(html);
        expect(deadClassSelectors(html)).toEqual(['ghost']);
    });
});
