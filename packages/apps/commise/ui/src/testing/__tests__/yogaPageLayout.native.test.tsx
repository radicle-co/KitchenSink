/**
 * The page layout helper against trees whose boxes are worked out by hand: the real Yoga engine, the real faces, and the
 * styles as React Native Web and Tamagui declare them. A helper that ignores a style answers a wrong height without a
 * failure, so each case holds one style that moves a box.
 */
import { cleanup, screen } from '@testing-library/react';
import { View } from 'react-native';
import { View as TamaguiView } from 'tamagui';
import { afterEach, describe, expect, it } from 'vitest';

import { Text } from '../../text/Text.native.js';
import { bodyFontFace } from '../../tokens/scale.js';
import { measureTextWidth } from '../measureText.js';
import { glyphStub } from '../lucideNativeGlyph.native.js';
import { renderWithTamagui } from '../tamaguiTesting.native.js';
import { layOutPage } from '../yogaPageLayout.js';

afterEach(cleanup);

/** The body role at the default text size. */
const BODY = { fontSize: 16, lineHeight: 24 } as const;
/** A width that holds `words` on one line, and no more. */
const widthOf = (words: string): number => Math.ceil(measureTextWidth(words, bodyFontFace.normal, BODY.fontSize)) + 1;

const render = (tree: React.ReactElement): void => {
    renderWithTamagui(<View testID="root">{tree}</View>, 'light');
};

const layOut = (width: number, height?: number): ((id: string) => ReturnType<ReturnType<typeof layOutPage>>) => {
    const boxOf = layOutPage(screen.getByTestId('root'), { width, height });

    return (id) => boxOf(screen.getByTestId(id));
};

describe('layOutPage', () => {
    it('gives a wrapped text one leading for each line, and puts what follows below it', () => {
        render(
            <>
                <Text testID="first">mmmm mmmm mmmm</Text>
                <Text testID="second">mmmm</Text>
            </>,
        );
        const box = layOut(widthOf('mmmm'));

        expect(box('first').height).toBe(3 * BODY.lineHeight);
        expect(box('second').top).toBe(3 * BODY.lineHeight);
    });

    it('takes the size and leading the tree draws at twice the text size', () => {
        renderWithTamagui(
            <View testID="root">
                <Text testID="words">mm mm</Text>
            </View>,
            'light',
            2,
        );

        // The box holds both words on one line at 16 pt and only one of them at 32 pt, so two lines of 48. A helper that
        // read the size wrong would answer one line, and one that read the leading wrong two lines of 24.
        expect(layOut(widthOf('mm mm'))('words').height).toBe(2 * 2 * BODY.lineHeight);
    });

    it('breaks a word at a soft hyphen, where the hyphen it shows still fits', () => {
        render(<Text testID="word">{'mmmm\u00admmmm'}</Text>);

        expect(layOut(widthOf('mmmm-'))('word').height).toBe(2 * BODY.lineHeight);
        expect(layOut(widthOf('mmmmmmmm'))('word').height).toBe(BODY.lineHeight);
    });

    it('breaks a word that is wider than the box, as React Native does', () => {
        render(<Text testID="word">mmmmmmmmmmmm</Text>);

        expect(layOut(widthOf('mmmm'))('word').height).toBe(3 * BODY.lineHeight);
    });

    it('counts padding, a Tamagui gap and Tamagui margins', () => {
        render(
            <TamaguiView testID="column" paddingVertical={10} gap={8}>
                <TamaguiView testID="first" height={20} marginVertical={4} />
                <TamaguiView testID="second" height={20} marginHorizontal={5} />
            </TamaguiView>,
        );
        const box = layOut(100);

        expect(box('first').top).toBe(14);
        expect(box('second')).toEqual({ left: 5, top: 46, width: 90, height: 20 });
        expect(box('column').height).toBe(76);
    });

    it.each([
        ['Tamagui', <TamaguiView key="t" testID="rest" flex={1} />],
        ['React Native', <View key="r" testID="rest" style={{ flex: 1 }} />],
    ])('gives the %s `flex: 1` box the height that is left', (_, rest) => {
        render(
            <View style={{ height: 200 }}>
                <View style={{ height: 50 }} />
                {rest}
            </View>,
        );

        expect(layOut(100)('rest')).toEqual({ left: 0, top: 50, width: 100, height: 150 });
    });

    it('takes no room for an absolute box, and places it by its edges', () => {
        render(
            <View style={{ height: 100 }}>
                <View testID="over" style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: 30 }} />
                <View testID="under" style={{ height: 10 }} />
            </View>,
        );
        const box = layOut(100);

        expect(box('over')).toEqual({ left: 0, top: 70, width: 100, height: 30 });
        expect(box('under').top).toBe(0);
    });

    it('lays out to the height it is given', () => {
        render(<View testID="rest" style={{ flex: 1 }} />);

        expect(layOut(100, 300)('root').height).toBe(300);
    });

    it('refuses a text whose face it cannot read, rather than assume one', () => {
        render(<div>loose words</div>);

        expect(() => layOut(100)).toThrow(/cannot read the text "loose words"/u);
    });

    it('refuses a style it cannot model', () => {
        render(<View style={{ alignItems: 'baseline' }} />);

        expect(() => layOut(100)).toThrow(/cannot model alignItems/u);
    });

    it('refuses an element that is not in the tree it laid out', () => {
        render(<View />);
        const boxOf = layOutPage(screen.getByTestId('root'), { width: 100 });

        expect(() => boxOf(document.body)).toThrow(/not in the tree/u);
    });

    it('does not shrink a text that no style lets shrink, as React Native does not', () => {
        render(
            <View style={{ height: 100 }}>
                <Text>mmmm mmmm mmmm</Text>
                <Text>mmmm mmmm mmmm</Text>
                <View testID="dock" style={{ height: 40 }} />
            </View>,
        );

        expect(layOut(widthOf('mmmm'))('dock').top).toBe(6 * BODY.lineHeight);
    });

    it('keeps a long text its width beside a fixed box in a row', () => {
        const width = widthOf('mmmm');
        render(
            <View style={{ flexDirection: 'row' }}>
                <Text>mmmm mmmm</Text>
                <View testID="fixed" style={{ width: 40 }} />
            </View>,
        );

        expect(layOut(width)('fixed').left).toBeGreaterThan(width - 40);
    });

    it('gives an icon the room of its size', () => {
        const Glyph = glyphStub('house');
        render(
            <View style={{ flexDirection: 'row' }}>
                <Glyph size={20} />
                <Text testID="label">mmmm</Text>
            </View>,
        );

        expect(layOut(200)('label').left).toBe(20);
    });

    it('lays a text that holds only nested texts out as one paragraph', () => {
        render(
            <Text testID="outer">
                <Text>mm</Text>
                <Text> mm</Text>
            </Text>,
        );

        // The width holds one of the words, so a paragraph takes two lines; boxes side by side would take one.
        expect(layOut(widthOf('mm'))('outer').height).toBe(2 * BODY.lineHeight);
    });

    it.each([
        [
            'a box inside a text',
            <Text key="b">
                a<View />
            </Text>,
            /box inside the text/u,
        ],
        [
            'a nested text of another size',
            <Text key="n">
                a<Text typeRole="label">b</Text>
            </Text>,
            /nested text/u,
        ],
        [
            'a one-line clamp',
            <Text key="c" numberOfLines={1}>
                a
            </Text>,
            /line clamp/u,
        ],
        [
            'a two-line clamp',
            <Text key="d" numberOfLines={2}>
                a
            </Text>,
            /line clamp/u,
        ],
    ])('refuses %s', (_, tree, error) => {
        render(tree);

        expect(() => layOut(200)).toThrow(error);
    });

    // Set on the element, because React Native's style types admit none of these strings.
    it.each([
        ['paddingTop', '10%'],
        ['paddingLeft', '2rem'],
        ['width', '2rem'],
        ['position', 'fixed'],
        ['top', '5px'],
        ['aspectRatio', '2'],
    ] as const)('refuses a style it cannot model: %s %s', (property, value) => {
        render(<View testID="styled" />);
        screen.getByTestId('styled').style[property] = value;

        expect(() => layOut(200)).toThrow(new RegExp(`cannot model ${property}`, 'u'));
    });

    it('gives the content of a scroller all the height it wants', () => {
        render(
            <View style={{ height: 50, overflow: 'scroll' }}>
                <View testID="content" style={{ flexDirection: 'column', flexWrap: 'wrap' }}>
                    <View style={{ height: 40 }} />
                    <View style={{ height: 40 }} />
                </View>
            </View>,
        );

        expect(layOut(100)('content').height).toBe(80);
    });

    it('refuses a Tamagui flex class whose rule it never saw', () => {
        render(<View testID="late" />);
        screen.getByTestId('late').classList.add('_f-123');

        expect(() => layOut(100)).toThrow(/flex/u);
    });
});
