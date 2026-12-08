/**
 * Trigger 4 of the kinds rule (CODING_STANDARDS §11.1): an orchestration component "nests our components with element
 * children". This pins the detector that finds the render-tagged exports that do it, so the debt list in
 * `patternRegister.test.ts` can only shrink.
 *
 * @module repoGuards/nestedElementChildren
 */
import { describe, expect, it } from 'vitest';

import { renderExportsNestingElements } from './nestedElementChildren.js';

const RENDER = '/**\n * A row.\n *\n * @componentKind render\n */\n';

describe('renderExportsNestingElements', () => {
    it('flags a render export that puts an element child inside a component imported from the repo', () => {
        const source =
            `import { Sheet } from '@commise/ui/sheet';\n${RENDER}` +
            'export const Row = () => <Sheet><b /></Sheet>;\n';

        expect(renderExportsNestingElements(source)).toEqual(['Row']);
    });

    it('flags a relative import and a component declared in the same file', () => {
        const source =
            `import { Frame } from './Frame.js';\nconst Cell = () => <i />;\n${RENDER}` +
            'export function Row() {\n    return <Frame><Cell /></Frame>;\n}\n';

        expect(renderExportsNestingElements(source)).toEqual(['Row']);
    });

    it('flags an element child that sits inside an expression container', () => {
        const source =
            `import { Sheet } from '@commise/ui/sheet';\n${RENDER}` +
            'export const Row = ({ on }: { on: boolean }) => <Sheet>{on ? <b /> : null}</Sheet>;\n';

        expect(renderExportsNestingElements(source)).toEqual(['Row']);
    });

    it('does not flag a string child', () => {
        const source = `import { Button } from '@commise/ui/button';\n${RENDER}export const Row = () => <Button>Save</Button>;\n`;

        expect(renderExportsNestingElements(source)).toEqual([]);
    });

    it('does not flag a bare children pass-through', () => {
        const source =
            `import { Sheet } from '@commise/ui/sheet';\n${RENDER}` +
            'export const Row = ({ children }: { children: unknown }) => <Sheet>{children}</Sheet>;\n';

        expect(renderExportsNestingElements(source)).toEqual([]);
    });

    it('does not flag a Tamagui, React Native or DOM parent', () => {
        const source =
            `import { View } from 'react-native';\nimport { YStack } from 'tamagui';\n${RENDER}` +
            'export const Row = () => <YStack><View><b /></View></YStack>;\n';

        expect(renderExportsNestingElements(source)).toEqual([]);
    });

    it('does not flag a styled() binding declared in the file', () => {
        const source =
            `import { styled, View } from 'tamagui';\nconst Box = styled(View, {});\n${RENDER}` +
            'export const Row = () => <Box><b /></Box>;\n';

        expect(renderExportsNestingElements(source)).toEqual([]);
    });

    it('does not flag the export when the nesting sits only in a module-local helper', () => {
        const source =
            `import { Sheet } from '@commise/ui/sheet';\nconst Inner = () => <Sheet><b /></Sheet>;\n${RENDER}` +
            'export const Row = () => <Inner />;\n';

        expect(renderExportsNestingElements(source)).toEqual([]);
    });

    it('does not flag an orchestration export', () => {
        const source =
            "import { Sheet } from '@commise/ui/sheet';\n/**\n * A row.\n *\n * @componentKind orchestration\n */\n" +
            'export const Row = () => <Sheet><b /></Sheet>;\n';

        expect(renderExportsNestingElements(source)).toEqual([]);
    });

    it('names each flagged export once, in source order', () => {
        const source =
            `import { Sheet } from '@commise/ui/sheet';\n${RENDER}export const One = () => <Sheet><b /></Sheet>;\n\n` +
            `${RENDER}export const Two = () => <Sheet><i /></Sheet>;\n`;

        expect(renderExportsNestingElements(source)).toEqual(['One', 'Two']);
    });
});
