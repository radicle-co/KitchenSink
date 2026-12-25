/**
 * The bounds reader of the refused-Done device proof (003A U12-C1), run on REAL Maestro hierarchy dumps from the
 * iOS Simulator and the Android emulator, pruned to the nodes the reader reads (`__fixtures__/sheetBounds`). Both
 * answers are shown: a covered note and a keyboard that is up print FAIL, a clear sheet prints OK.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { boundsLine, judgeBounds, keyboardElementIn, parseBounds, readSheet, type DumpNode } from '../sheetBounds.js';

const fixture = (name: string): DumpNode =>
    JSON.parse(
        readFileSync(fileURLToPath(new URL(`../__fixtures__/sheetBounds/${name}.json`, import.meta.url)), 'utf8'),
    ) as DumpNode;

const lineOf = (dump: DumpNode, platform: string, baseline?: DumpNode): string => {
    const reading = readSheet(dump, platform, baseline);

    return boundsLine(reading, judgeBounds(reading));
};

describe('parseBounds', () => {
    it('reads the dump’s [left,top][right,bottom] text, negative edges included', () => {
        expect(parseBounds('[16,446][386,466]')).toEqual({ left: 16, top: 446, right: 386, bottom: 466 });
        expect(parseBounds('[17,-2599][17,-2599]')).toEqual({ left: 17, top: -2599, right: 17, bottom: -2599 });
    });

    it.each(['', '16,446,386,466', '[a,b][c,d]', undefined])('refuses %j', (text) => {
        expect(parseBounds(text)).toBeUndefined();
    });
});

describe('the keyboard in a real keyboard-up dump', () => {
    it('Android: the input method is in the app’s hierarchy', () => {
        expect(keyboardElementIn(fixture('androidKeyboardUp'))).toMatch(/inputmethod/);
    });

    it('iOS: the keyboard’s own views are in the hierarchy', () => {
        expect(keyboardElementIn(fixture('iosKeyboardUp'))).toBe('inputView');
    });
});

describe('BOUNDS FAIL on a sheet with the keyboard up', () => {
    it('iOS, default text: the footer lifts over the note, and the keyboard is up', () => {
        const line = lineOf(fixture('iosKeyboardUp'), 'ios');

        expect(line).toMatch(/^BOUNDS FAIL platform=ios /);
        expect(line).toContain('the footer covers the note (note bottom 466 > footer top 450)');
        expect(line).toContain('a keyboard is up (present:inputView)');
    });

    it('Android: the keyboard is up (and no note is drawn yet, which is missing, not clear)', () => {
        const line = lineOf(fixture('androidKeyboardUp'), 'android');

        expect(line).toMatch(/^BOUNDS FAIL platform=android /);
        expect(line).toContain('note is missing from the dump');
        expect(line).toContain('a keyboard is up (present:com.google.android.inputmethod');
    });
});

describe('BOUNDS OK on a refused Done, keyboard down (real dumps, default text)', () => {
    const cleanSheets: [platform: 'ios' | 'android', fixtureName: string][] = [
        ['ios', 'iosRefused'],
        ['android', 'androidRefused'],
    ];

    it.each(cleanSheets)('%s: the note sits between the header and the footer, with no keyboard', (platform, name) => {
        const line = lineOf(fixture(name), platform);

        expect(line).toMatch(new RegExp(`^BOUNDS OK platform=${platform} `));
        expect(line).toContain('keyboard=absent');
    });

    it('names each element’s bounds in the line, so a reviewer can read the numbers', () => {
        expect(lineOf(fixture('iosRefused'), 'ios')).toBe(
            'BOUNDS OK platform=ios note=[16,471][386,491] footer=[16,724][386,824] header=[0,81][402,125] label=[16,386][80,459] keyboard=absent',
        );
    });
});

describe('each bound fails alone (a real clear dump with one edge moved)', () => {
    const moved = (
        name: string,
        id: string,
        edit: (box: [number, number, number, number]) => [number, number, number, number],
    ): DumpNode => {
        const dump = JSON.parse(JSON.stringify(fixture(name))) as DumpNode & { children?: unknown[] };

        const visit = (node: DumpNode): void => {
            const attributes = node.attributes as Record<string, string> | undefined;

            if (attributes?.['resource-id'] === id) {
                const [left = 0, top = 0, right = 0, bottom = 0] =
                    (attributes['bounds'] ?? '').match(/-?\d+/g)?.map(Number) ?? [];
                const [a, b, c, d] = edit([left, top, right, bottom]);

                attributes['bounds'] = `[${String(a)},${String(b)}][${String(c)},${String(d)}]`;
            }

            node.children?.forEach(visit);
        };

        visit(dump);

        return dump;
    };

    it('the footer rises over the note', () => {
        const line = lineOf(
            moved('iosRefused', 'ingredientSheetFooter', ([l, , r, b]) => [l, 480, r, b]),
            'ios',
        );

        expect(line).toMatch(/^BOUNDS FAIL .* :: the footer covers the note \(note bottom 491 > footer top 480\)$/);
    });

    it('the header comes down over the note', () => {
        const line = lineOf(
            moved('iosRefused', 'sheetTitleRow', ([l, t, r]) => [l, t, r, 480]),
            'ios',
        );

        expect(line).toContain('the header covers the note (note top 471 < header bottom 480)');
        expect(line).toContain('the header covers the Amount label (label top 386 < header bottom 480)');
    });

    it('the header comes down over the label only', () => {
        const line = lineOf(
            moved('iosRefused', 'sheetTitleRow', ([l, t, r]) => [l, t, r, 400]),
            'ios',
        );

        expect(line).toContain('the header covers the Amount label (label top 386 < header bottom 400)');
        expect(line).not.toContain('covers the note');
    });

    it.each(['ingredientAmountNote', 'ingredientSheetFooter', 'sheetTitleRow', 'ingredientAmountColumn'])(
        'a dump without %s fails instead of passing',
        (id) => {
            const text = JSON.stringify(fixture('iosRefused')).replace(`"${id}"`, '"renamed"');
            const line = lineOf(JSON.parse(text) as DumpNode, 'ios');

            expect(line).toMatch(/^BOUNDS FAIL .* is missing from the dump/);
        },
    );
});

describe('the footer-lift signal, against a keyboard-down baseline', () => {
    /** The same real dump with the keyboard's own nodes removed, so only the footer's position can say "keyboard". */
    const isKeyboardNode = (node: DumpNode): boolean =>
        /inputmethod|^UIKeyboard|^inputView$/.test(node.attributes?.['resource-id'] ?? '');
    const withoutKeyboardNodes = (node: DumpNode): DumpNode => ({
        ...node,
        children: (node.children ?? []).filter((child) => !isKeyboardNode(child)).map(withoutKeyboardNodes),
    });

    it.each([
        ['ios', 'iosKeyboardUp', 'iosBaseline'],
        ['android', 'androidKeyboardUp', 'androidBaseline'],
    ])('%s: a footer far above its baseline position reads as a keyboard', (platform, up, baseline) => {
        const stripped = withoutKeyboardNodes(fixture(up));

        expect(readSheet(stripped, platform, fixture(baseline)).keyboard).toBe('present:footer-lifted');
    });

    it.each([
        ['ios', 'iosRefused', 'iosBaseline'],
        ['android', 'androidRefused', 'androidBaseline'],
    ])('%s: a footer at its baseline position reads as no keyboard', (platform, refused, baseline) => {
        expect(readSheet(fixture(refused), platform, fixture(baseline)).keyboard).toBe('absent');
    });
});

describe('the footer-lift signal at its edge, and a keyboard node with no size', () => {
    const HEIGHT = 1000;
    const dumpWith = (footerBottom: number, extra: readonly DumpNode[] = []): DumpNode => ({
        attributes: { bounds: `[0,0][400,${String(HEIGHT)}]` },
        children: [
            {
                attributes: {
                    'resource-id': 'ingredientSheetFooter',
                    bounds: `[0,${String(footerBottom - 100)}][400,${String(footerBottom)}]`,
                },
            },
            ...extra,
        ],
    });
    const baseline = dumpWith(900);

    it.each([
        ['9%', 810, 'absent'],
        ['11%', 790, 'present:footer-lifted'],
    ])('a footer %s of the screen above its baseline reads as %s', (_share, footerBottom, answer) => {
        expect(readSheet(dumpWith(footerBottom), 'ios', baseline).keyboard).toBe(answer);
    });

    it('a footer below its baseline is no keyboard', () => {
        expect(readSheet(dumpWith(950), 'ios', baseline).keyboard).toBe('absent');
    });

    it('an input-method node with no size is no keyboard', () => {
        const empty: DumpNode = {
            attributes: { 'resource-id': 'com.google.android.inputmethod.latin:id/x', bounds: '[0,500][0,500]' },
        };

        expect(readSheet(dumpWith(900, [empty]), 'android').keyboard).toBe('absent');
    });
});

describe('bounds that touch are clear, and the footer-lift signal reads one direction only', () => {
    const HEIGHT = 1000;
    const nodeAt = (id: string, top: number, bottom: number): DumpNode => ({
        attributes: { 'resource-id': id, bounds: `[0,${String(top)}][400,${String(bottom)}]` },
    });
    /** A clear sheet with a gap at every edge: header to 100, label 110 to 160, note 170 to 190, footer from 200. */
    const sheet = (
        edges: { noteTop?: number; noteBottom?: number; labelTop?: number; footerBottom?: number } = {},
    ) => ({
        attributes: { bounds: `[0,0][400,${String(HEIGHT)}]` },
        children: [
            nodeAt('sheetTitleRow', 0, 100),
            nodeAt('ingredientAmountColumn', edges.labelTop ?? 110, 160),
            nodeAt('ingredientAmountNote', edges.noteTop ?? 170, edges.noteBottom ?? 190),
            nodeAt('ingredientSheetFooter', 200, edges.footerBottom ?? 300),
        ],
    });

    it('a note whose bottom edge is the footer top is clear', () => {
        expect(lineOf(sheet({ noteBottom: 200 }), 'ios')).toMatch(/^BOUNDS OK /);
        expect(lineOf(sheet({ noteBottom: 201 }), 'ios')).toMatch(/^BOUNDS FAIL .*the footer covers the note/);
    });

    it('a note whose top edge is the header bottom is clear', () => {
        expect(lineOf(sheet({ noteTop: 100 }), 'ios')).toMatch(/^BOUNDS OK /);
        expect(lineOf(sheet({ noteTop: 99 }), 'ios')).toMatch(/^BOUNDS FAIL .*the header covers the note/);
    });

    it('an Amount label whose top edge is the header bottom is clear', () => {
        expect(lineOf(sheet({ labelTop: 100 }), 'ios')).toMatch(/^BOUNDS OK /);
        expect(lineOf(sheet({ labelTop: 99 }), 'ios')).toMatch(/^BOUNDS FAIL .*the header covers the Amount label/);
    });

    it('a footer far below its baseline is no keyboard, and one far above it is', () => {
        const baseline = sheet({ footerBottom: 900 });

        expect(readSheet(sheet({ footerBottom: 1050 }), 'ios', baseline).keyboard).toBe('absent');
        expect(readSheet(sheet({ footerBottom: 750 }), 'ios', baseline).keyboard).toBe('present:footer-lifted');
    });

    it('an iOS keyboard-up dump without its inputView node still reads present, through the layout view', () => {
        const withoutInputView = (node: DumpNode): DumpNode => ({
            ...node,
            children: (node.children ?? [])
                .filter((child) => child.attributes?.['resource-id'] !== 'inputView')
                .map(withoutInputView),
        });
        const dump = withoutInputView(fixture('iosKeyboardUp'));

        expect(keyboardElementIn(dump)).toMatch(/^UIKeyboardLayoutStar/);
        expect(lineOf(dump, 'ios')).toContain('a keyboard is up (present:UIKeyboardLayoutStar');
    });

    it('the window height, not the lowest node, is the screen height when the root has a box', () => {
        const tall = nodeAt('someTallNode', 1900, 2000);
        const baseline = {
            ...sheet({ footerBottom: 900 }),
            children: [...sheet({ footerBottom: 900 }).children, tall],
        };
        const lifted = { ...sheet({ footerBottom: 750 }), children: [...sheet({ footerBottom: 750 }).children, tall] };

        expect(readSheet(lifted, 'ios', baseline).keyboard).toBe('present:footer-lifted');
    });

    it('with no window box (an Android root), the lowest node is the screen height', () => {
        const androidDump = (footerBottom: number): DumpNode => ({
            attributes: {},
            children: [
                nodeAt('statusBar', 0, 50),
                nodeAt('ingredientSheetFooter', footerBottom - 100, footerBottom),
                nodeAt('navBar', 950, 1000),
            ],
        });
        const baseline = androidDump(900);

        expect(readSheet(androidDump(810), 'android', baseline).keyboard).toBe('absent');
        expect(readSheet(androidDump(790), 'android', baseline).keyboard).toBe('present:footer-lifted');
    });

    it('a root and a child with no attributes at all are read without a throw', () => {
        const dump: DumpNode = { children: [{}, nodeAt('ingredientSheetFooter', 800, 900)] };

        expect(readSheet(dump, 'android').screenHeight).toBe(900);
    });

    it('a dump with no footer, given a baseline that has one, says what is missing and reads no keyboard', () => {
        const noFooter: DumpNode = {
            attributes: { bounds: `[0,0][400,${String(HEIGHT)}]` },
            children: [nodeAt('sheetTitleRow', 0, 100), nodeAt('ingredientAmountColumn', 110, 160)],
        };
        const line = lineOf(noFooter, 'ios', sheet());

        expect(line).toContain('footer=missing');
        expect(line).toContain('keyboard=absent');
        expect(line).toContain('note is missing from the dump; footer is missing from the dump');
    });

    it('a keyboard node with no bounds at all is no keyboard', () => {
        expect(keyboardElementIn({ children: [{ attributes: { 'resource-id': 'inputView' } }] })).toBeUndefined();
    });

    it.each(['myinputView', 'inputViewHint', 'noUIKeyboardHere'])(
        'an id that only contains a keyboard name (%s) is no keyboard',
        (id) => {
            expect(keyboardElementIn({ children: [nodeAt(id, 0, 100)] })).toBeUndefined();
        },
    );
});
