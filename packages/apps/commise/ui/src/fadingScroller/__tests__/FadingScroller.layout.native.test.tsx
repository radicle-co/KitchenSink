/**
 * The height the native scroller takes, laid out with the real Yoga engine from the styles its two levels resolve.
 * The test DOM drops the web rule of `flex={1}`, so a level written that way reads as one that neither grows nor shrinks.
 * On a phone it has a basis of 0, which this test cannot show.
 *
 * Mutation lens: take a level's grow or shrink away, or write `flex={1}`, and a row fails.
 */
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import Yoga, { type Node } from 'yoga-layout';

import { renderWithTamagui, resolvedStyle } from '../../testing/tamaguiTesting.native.js';
import { FadingScroller } from '../FadingScroller.native.js';
import { Text } from '../../text/Text.native.js';

afterEach(cleanup);

interface Flex {
    readonly grow: string;
    readonly shrink: string;
    readonly basis: string;
    /** The `flex` shorthand, which React Native reads as grow with a basis of 0. */
    readonly flex: string;
}

const flexOf = (element: HTMLElement): Flex => ({
    grow: resolvedStyle(element, 'flexGrow'),
    shrink: resolvedStyle(element, 'flexShrink'),
    basis: resolvedStyle(element, 'flexBasis'),
    flex: resolvedStyle(element, 'flex'),
});

/** The flex styles of the wrapper and the scroll view, outermost first. */
const levels = (): readonly [Flex, Flex] => {
    renderWithTamagui(
        <FadingScroller label="Step">
            <Text typeRole="body">x</Text>
        </FadingScroller>,
        'light',
    );
    const frame = screen.getByText('x').parentElement?.parentElement;
    const wrapper = frame?.parentElement;

    if (!(frame instanceof HTMLElement) || !(wrapper instanceof HTMLElement)) {
        throw new Error('no scroller');
    }

    return [flexOf(wrapper), flexOf(frame)];
};

const styled = ({ grow, shrink, basis, flex }: Flex): Node => {
    const node = Yoga.Node.create();

    // A lone number is React Native's own `flex`. "1 1 auto" is only how the web build writes the longhands.
    if (/^\d+$/u.test(flex)) {
        node.setFlex(Number.parseFloat(flex));
    } else {
        node.setFlexGrow(Number(grow || '0'));
        node.setFlexShrink(Number(shrink || '0'));
    }

    if (basis !== '' && basis !== 'auto') {
        node.setFlexBasis(Number.parseFloat(basis));
    }

    node.setMinHeight(0);

    return node;
};

/** The height of the wrapper in a column of the given limit, over content of the given height. */
const heightIn = (parent: { height?: number; maxHeight?: number }, contentHeight: number): number => {
    const [outer, inner] = levels();
    const root = Yoga.Node.create();
    root.setHeight(parent.height);
    root.setMaxHeight(parent.maxHeight);
    const wrapper = styled(outer);
    const frame = styled(inner);
    frame.setOverflow(Yoga.OVERFLOW_SCROLL);
    const content = Yoga.Node.create();
    content.setHeight(contentHeight);
    content.setFlexShrink(0);
    frame.insertChild(content, 0);
    wrapper.insertChild(frame, 0);
    root.insertChild(wrapper, 0);
    root.calculateLayout(390, undefined);
    const height = wrapper.getComputedHeight();
    root.freeRecursive();
    cleanup();

    return height;
};

describe('the native FadingScroller’s height', () => {
    it.each([
        ['a short content in a limited parent takes its own height', { maxHeight: 300 }, 100, 100],
        ['a long content in a limited parent stops at the limit', { maxHeight: 300 }, 900, 300],
        ['a long content shrinks into a fixed parent', { height: 400 }, 900, 400],
        ['a short content fills a fixed parent', { height: 400 }, 100, 400],
    ])('%s', (_, parent, content, height) => {
        expect(heightIn(parent, content)).toBe(height);
    });
});
