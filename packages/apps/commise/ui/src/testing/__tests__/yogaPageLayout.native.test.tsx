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
import { bodyFontFace, displayFontFace } from '../../tokens/scale.js';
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

    it.each([
        ['the size it was given', 20, 20],
        ["Lucide's size when given none", undefined, 24],
    ])('gives an icon %s', (_, size, room) => {
        const Glyph = glyphStub('house');
        render(
            <View style={{ flexDirection: 'row' }}>
                <Glyph size={size} />
                <Text testID="label">mmmm</Text>
            </View>,
        );

        expect(layOut(200)('label').left).toBe(room);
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
        ['position', 'sticky'],
        ['top', '5px'],
        ['aspectRatio', '2'],
    ] as const)('refuses a style it cannot model: %s %s', (property, value) => {
        render(<View testID="styled" />);
        screen.getByTestId('styled').style[property] = value;

        expect(() => layOut(200)).toThrow(new RegExp(`cannot model ${property}`, 'u'));
    });

    // `auto` is what React Native Web's ScrollView declares.
    it.each(['scroll', 'auto'])('gives the content of a scroller all the height it wants: %s', (overflow) => {
        render(
            <View testID="scroller" style={{ height: 50 }}>
                <View testID="content" style={{ flexDirection: 'column', flexWrap: 'wrap' }}>
                    <View style={{ height: 40 }} />
                    <View style={{ height: 40 }} />
                </View>
            </View>,
        );
        screen.getByTestId('scroller').style.overflowY = overflow;

        expect(layOut(100)('content').height).toBe(80);
    });

    it('refuses a Tamagui flex class whose rule it never saw', () => {
        render(<View testID="late" />);
        screen.getByTestId('late').classList.add('_f-123');

        expect(() => layOut(100)).toThrow(/flex/u);
    });

    it('reads padding and margin that a token sets on all sides', () => {
        render(
            <>
                <TamaguiView testID="padded" padding="$4">
                    <View style={{ height: 10 }} />
                </TamaguiView>
                <TamaguiView testID="spaced" margin="$4" height={10} />
            </>,
        );
        const box = layOut(100);

        expect(box('padded').height).toBe(42);
        expect(box('spaced')).toEqual({ left: 16, top: 58, width: 68, height: 10 });
    });

    // Tamagui writes these as CSS logical properties. The app reads left to right, so they are left and right.
    it.each([
        ['paddingStart', 4, 0, 96],
        ['paddingEnd', 0, 0, 96],
        ['marginStart', 4, 0, 96],
        ['marginEnd', 0, 0, 96],
    ] as const)('reads %s as a physical edge', (property, left, top, width) => {
        render(
            property.startsWith('padding') ? (
                <TamaguiView {...{ [property]: 4 }}>
                    <View testID="edged" style={{ height: 10 }} />
                </TamaguiView>
            ) : (
                <TamaguiView testID="edged" {...{ [property]: 4 }} height={10} />
            ),
        );

        expect(layOut(100)('edged')).toEqual({ left, top, width, height: 10 });
    });

    it.each([
        ['start', 4],
        ['end', 76],
    ] as const)('places an absolute box by %s', (property, left) => {
        render(
            <View>
                <TamaguiView testID="edged" position="absolute" {...{ [property]: 4 }} width={20} height={10} />
            </View>,
        );

        expect(layOut(100)('edged').left).toBe(left);
    });

    it.each([
        ['a zero-width space', 'mm mm\u200bmm', 'mm mm'],
        ['a typed hyphen', 'mm mm-mm', 'mm mm-'],
        ['a dash', 'mm mm\u2013mm', 'mm mm\u2013'],
    ])('wraps at %s', (_, words, firstLine) => {
        render(
            <Text testID="words" alignSelf="flex-start">
                {words}
            </Text>,
        );

        expect(layOut(widthOf(firstLine))('words').width).toBeGreaterThan(widthOf(firstLine) - 2);
    });

    it('takes the width of the hyphen it draws', () => {
        render(
            <Text testID="words" alignSelf="flex-start">
                {'mm mm\u00adm'}
            </Text>,
        );

        expect(layOut(widthOf('mm mm'))('words').width).toBeLessThanOrEqual(widthOf('mmm'));
    });

    it('ends a line at a newline', () => {
        render(<Text testID="words">{'mm\nmm'}</Text>);

        expect(layOut(200)('words').height).toBe(2 * BODY.lineHeight);
    });

    it.each([
        ['fontSize', '20px'],
        ['fontFamily', displayFontFace.semibold],
    ] as const)('refuses a nested text that differs only in %s', (property, value) => {
        render(
            <Text>
                a<Text testID="inner">b</Text>
            </Text>,
        );
        screen.getByTestId('inner').style[property] = value;

        expect(() => layOut(200)).toThrow(/nested text/u);
    });

    it.each([
        ['alignContent', 'center'],
        ['letterSpacing', '1px'],
        ['textTransform', 'uppercase'],
        ['boxSizing', 'content-box'],
    ] as const)('refuses a style it does not model: %s', (property, value) => {
        render(<View testID="styled" />);
        screen.getByTestId('styled').style[property] = value;

        expect(() => layOut(200)).toThrow(new RegExp(`cannot model ${property}`, 'u'));
    });

    it.each([
        ['letterSpacing', '1px'],
        ['textTransform', 'uppercase'],
    ] as const)('refuses a nested text with %s', (property, value) => {
        render(
            <Text>
                a<Text testID="inner">b</Text>
            </Text>,
        );
        screen.getByTestId('inner').style[property] = value;

        expect(() => layOut(200)).toThrow(new RegExp(`cannot model ${property}`, 'u'));
    });

    it('refuses an svg, which it would otherwise leave out', () => {
        render(
            <View>
                <svg />
            </View>,
        );

        expect(() => layOut(200)).toThrow(/svg/u);
    });

    it('refuses an absolute child of a static box', () => {
        render(
            <View testID="parent">
                <View style={{ position: 'absolute', height: 10 }} />
            </View>,
        );
        screen.getByTestId('parent').style.position = 'static';

        expect(() => layOut(200)).toThrow(/static/u);
    });

    it.each([
        ['its own flexGrow', <TamaguiView key="g" flex={1} flexGrow={2} />],
        ['a negative flex', <TamaguiView key="n" flex={-1} />],
    ])('refuses a flex with %s', (_, tree) => {
        render(tree);

        expect(() => layOut(200)).toThrow(/cannot model (?:the )?flex/u);
    });

    it('shares the height by the flex numbers', () => {
        render(
            <View style={{ height: 90 }}>
                <TamaguiView testID="two" flex={2} />
                <TamaguiView testID="one" flex={1} />
            </View>,
        );
        const box = layOut(100);

        expect([box('two').height, box('one').height]).toEqual([60, 30]);
    });

    it('places a box by alignSelf, alignItems and justifyContent', () => {
        render(
            <>
                <View testID="self" style={{ alignSelf: 'flex-end', width: 20, height: 10 }} />
                <View style={{ height: 100, alignItems: 'center', justifyContent: 'center' }}>
                    <View testID="centred" style={{ width: 20, height: 20 }} />
                </View>
            </>,
        );
        const box = layOut(100);

        expect(box('self').left).toBe(80);
        expect(box('centred')).toEqual({ left: 40, top: 50, width: 20, height: 20 });
    });

    it('counts a border and a column gap', () => {
        render(
            <View style={{ borderWidth: 3, flexDirection: 'row', columnGap: 8 }}>
                <View style={{ width: 20, height: 10 }} />
                <View testID="second" style={{ width: 20, height: 10 }} />
            </View>,
        );

        expect(layOut(100)('second')).toEqual({ left: 31, top: 3, width: 20, height: 10 });
    });

    it('leaves out a hidden box, and puts the children of a box-less wrapper in its place', () => {
        render(
            <View style={{ flexDirection: 'row' }}>
                <View style={{ display: 'none', width: 50 }} />
                <View testID="wrapper">
                    <View testID="first" style={{ width: 20 }} />
                    <View testID="second" style={{ width: 20 }} />
                </View>
            </View>,
        );
        screen.getByTestId('wrapper').style.display = 'contents';
        const box = layOut(100);

        expect([box('first').left, box('second').left]).toEqual([0, 20]);
    });

    it('shrinks a box that a style lets shrink', () => {
        render(
            <View style={{ flexDirection: 'row' }}>
                <View testID="first" style={{ width: 80, flexShrink: 1 }} />
                <View style={{ width: 80, flexShrink: 1 }} />
            </View>,
        );

        expect(layOut(100)('first').width).toBe(50);
    });

    it('draws no space where a word breaks at a zero-width space', () => {
        render(
            <Text testID="words" alignSelf="flex-start">
                {'mm mm\u200bmm'}
            </Text>,
        );

        expect(layOut(1000)('words').width).toBeLessThanOrEqual(widthOf('mm mmmm'));
    });

    it('holds a box at its minimum height', () => {
        render(<View testID="floor" style={{ minHeight: 40 }} />);

        expect(layOut(100)('floor').height).toBe(40);
    });

    it('keeps a character that is wider than its line on a line of its own', () => {
        render(<Text testID="word">W</Text>);

        expect(layOut(1)('word').height).toBe(BODY.lineHeight);
    });
});
