/**
 * The view switch's slot: one Tamagui view, 112 wide, with `marginStart: auto`, so it takes the end of the free space
 * in its parent. The test renderer has no layout, so this proves that the width and the auto margin reach the view.
 * Mutation lens: drop either property and a row fails.
 */
import { cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { render } from '../../testing/tamaguiTesting.native.js';
import { ViewSwitchSlot } from '../ViewSwitchSlot.native.js';

afterEach(cleanup);

describe('ViewSwitchSlot (native)', () => {
    it('holds its child at 112 and pushes itself to the end of the line', () => {
        const { getByText } = render(
            <ViewSwitchSlot>
                <span>switch</span>
            </ViewSwitchSlot>,
        );
        const slot = getByText('switch').parentElement;

        if (slot === null) {
            throw new Error('the slot has no element');
        }

        const style = getComputedStyle(slot);

        expect(style.width).toBe('112px');
        expect(style.marginInlineStart).toBe('auto');
    });
});
