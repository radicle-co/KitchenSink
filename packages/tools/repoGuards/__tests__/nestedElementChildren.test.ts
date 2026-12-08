import { describe, expect, it } from 'vitest';

import { componentsNestingElements, leafNests } from './nestedElementChildren.js';

const SHEET = "import { Sheet } from '@commise/ui/sheet';\n";

describe('componentsNestingElements', () => {
    it('flags a component that puts an element child inside a component imported from the repo', () => {
        const source = `${SHEET}export const Row = () => <Sheet><b /></Sheet>;\n`;

        expect(componentsNestingElements(source)).toEqual(['Row']);
    });

    it('flags an import from @kitchensink, a relative import and the web alias', () => {
        const kitchensink =
            "import { Frame } from '@kitchensink/ui';\nexport const Row = () => <Frame><b /></Frame>;\n";
        const relative = "import { Frame } from './Frame.js';\nexport const Row = () => <Frame><b /></Frame>;\n";
        const alias = "import { Frame } from '@/components/Frame';\nexport const Row = () => <Frame><b /></Frame>;\n";

        expect([kitchensink, relative, alias].map(componentsNestingElements)).toEqual([['Row'], ['Row'], ['Row']]);
    });

    it('flags a default import and a member of a namespace import', () => {
        const defaultImport = "import Frame from './Frame.js';\nexport const Row = () => <Frame><b /></Frame>;\n";
        const member = "import * as Ui from '@commise/ui';\nexport const Row = () => <Ui.Sheet><b /></Ui.Sheet>;\n";

        expect([defaultImport, member].map(componentsNestingElements)).toEqual([['Row'], ['Row']]);
    });

    it('flags a member of an imported component, as in Sheet.Body', () => {
        const source = `${SHEET}export const Row = () => <Sheet.Body><b /></Sheet.Body>;\n`;

        expect(componentsNestingElements(source)).toEqual(['Row']);
    });

    it('flags a parent declared in the same file, as an arrow or as a function declaration', () => {
        const arrow = 'const Frame = () => <i />;\nexport const Row = () => <Frame><b /></Frame>;\n';
        const declared = 'function Frame() {\n    return <i />;\n}\nexport const Row = () => <Frame><b /></Frame>;\n';

        expect([arrow, declared].map(componentsNestingElements)).toEqual([['Row'], ['Row']]);
    });

    it('flags an element child inside an expression container', () => {
        const source = `${SHEET}export const Row = ({ on }: { on: boolean }) => <Sheet>{on ? <b /> : null}</Sheet>;\n`;

        expect(componentsNestingElements(source)).toEqual(['Row']);
    });

    it('reports each export form once: declared, default and listed', () => {
        const source =
            `${SHEET}function One() {\n    return <Sheet><b /></Sheet>;\n}\nconst Two = () => <Sheet><b /></Sheet>;\n` +
            'export default One;\nexport { Two };\n';

        expect(componentsNestingElements(source)).toEqual(['One', 'Two']);
    });

    it('does not read the kind tag, so the guard owns which leaves are render', () => {
        const source =
            `${SHEET}/**\n * A row.\n *\n * @componentKind orchestration\n */\n` +
            'export const Row = () => <Sheet><b /></Sheet>;\n';

        expect(componentsNestingElements(source)).toEqual(['Row']);
    });

    it('does not flag a string child', () => {
        const source =
            "import { Button } from '@commise/ui/button';\n" + 'export const Row = () => <Button>Save</Button>;\n';

        expect(componentsNestingElements(source)).toEqual([]);
    });

    it('does not flag a bare children pass-through', () => {
        const source =
            `${SHEET}export const Row = ({ children }: { children: unknown }) => ` + '<Sheet>{children}</Sheet>;\n';

        expect(componentsNestingElements(source)).toEqual([]);
    });

    it('does not flag a Tamagui, React Native or DOM parent', () => {
        const source =
            "import { View } from 'react-native';\nimport { YStack } from 'tamagui';\n" +
            'export const Row = () => <YStack><View><b /></View></YStack>;\n';

        expect(componentsNestingElements(source)).toEqual([]);
    });

    it('does not flag a type-only import', () => {
        const wholeClause =
            "import type { Frame } from './Frame.js';\nexport const Row = () => <Frame><b /></Frame>;\n";
        const oneName = "import { type Frame } from './Frame.js';\nexport const Row = () => <Frame><b /></Frame>;\n";

        expect([wholeClause, oneName].map(componentsNestingElements)).toEqual([[], []]);
    });

    it('treats a styled() binding as ours exactly when its base is ours', () => {
        const primitive =
            "import { styled, YStack } from 'tamagui';\n" +
            'const Box = styled(YStack, {});\nconst Wide = styled(Box, {});\n' +
            'export const Row = () => <Wide><b /></Wide>;\n';
        const ours =
            "import { styled } from 'tamagui';\nimport { Card } from './Card.js';\nconst Box = styled(Card, {});\n" +
            'const Wide = styled(Box, {});\nexport const Row = () => <Wide><b /></Wide>;\n';

        expect([primitive, ours].map(componentsNestingElements)).toEqual([[], ['Row']]);
    });

    it('does not report a styled() binding as a component', () => {
        const source =
            "import { styled } from 'tamagui';\nimport { Card } from './Card.js';\n" +
            'export const Box = styled(Card, {});\n';

        expect(componentsNestingElements(source)).toEqual([]);
    });

    it('does not report a styled() binding that shares a statement with a component that nests', () => {
        const source =
            "import { styled } from 'tamagui';\nimport { Card } from './Card.js';\n" +
            'const Box = styled(Card, {}),\n    Row = () => <Card><b /></Card>;\nexport { Box, Row };\n';

        expect(componentsNestingElements(source)).toEqual(['Row']);
    });

    it('ends on two styled() bindings that point at each other', () => {
        const source =
            "import { styled } from 'tamagui';\nconst A = styled(B, {});\nconst B = styled(A, {});\n" +
            'export const Row = () => <A><b /></A>;\n';

        expect(componentsNestingElements(source)).toEqual([]);
    });

    it('does not count a lowercase tag, which is a DOM element and never a component', () => {
        const source = "import frame from './f.js';\nexport const Row = () => <frame><b /></frame>;\n";

        expect(componentsNestingElements(source)).toEqual([]);
    });

    it('does not count a hit inside another component against the one that renders it', () => {
        const source = `${SHEET}const Inner = () => <Sheet><b /></Sheet>;\nexport const Row = () => <Inner />;\n`;

        expect(componentsNestingElements(source)).toEqual(['Inner']);
    });

    it('names each flagged component once, in source order', () => {
        const source =
            `${SHEET}export const One = () => <Sheet><b /></Sheet>;\n\n` +
            'export const Two = () => <Sheet><i /></Sheet>;\n';

        expect(componentsNestingElements(source)).toEqual(['One', 'Two']);
    });

    it('flags a component wrapped in a call that is not styled(), such as memo()', () => {
        const source = `${SHEET}export const Row = memo(() => <Sheet><b /></Sheet>);\n`;

        expect(componentsNestingElements(source)).toEqual(['Row']);
    });

    it('counts a fragment as an element child', () => {
        const source = `${SHEET}export const Row = () => <Sheet><><b /></></Sheet>;\n`;

        expect(componentsNestingElements(source)).toEqual(['Row']);
    });

    it('does not report a lowercase function that nests, and leaves its neighbour alone', () => {
        const source = `${SHEET}function renderBody() { return <Sheet><b /></Sheet>; }\nexport const Row = () => <b />;\n`;

        expect(componentsNestingElements(source)).toEqual([]);
    });

    it('decides per declaration when two components share one statement', () => {
        const source = `${SHEET}const A = () => <Sheet><b /></Sheet>, B = () => <i />;\n`;

        expect(componentsNestingElements(source)).toEqual(['A']);
    });
});

describe('leafNests', () => {
    const catalogued = new Set(['Row']);

    it('does not count a leaf when nothing in the module nests', () => {
        const source = `${SHEET}export const Row = () => <b />;\nconst Body = () => <i />;\n`;

        expect(leafNests(source, 'Row', catalogued)).toBe(false);
    });

    it('counts a leaf that nests in its own body', () => {
        const source = `${SHEET}export const Row = () => <Sheet><b /></Sheet>;\n`;

        expect(leafNests(source, 'Row', catalogued)).toBe(true);
    });

    it('counts a leaf whose nesting moved into a module-local helper the catalogue does not list', () => {
        const source = `${SHEET}const Body = () => <Sheet><b /></Sheet>;\nexport const Row = () => <Body />;\n`;

        expect(leafNests(source, 'Row', catalogued)).toBe(true);
    });

    it('does not count a leaf when only another catalogued component of the module nests', () => {
        const source =
            `${SHEET}export const Row = () => <b />;\n` + 'export const Other = () => <Sheet><b /></Sheet>;\n';

        expect(leafNests(source, 'Row', new Set(['Row', 'Other']))).toBe(false);
    });
});
