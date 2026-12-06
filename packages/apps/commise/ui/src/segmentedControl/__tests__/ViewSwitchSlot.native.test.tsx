/**
 * The view switch's slot (#588): one Tamagui view that gives an icon-only switch its fixed 112 width (icon segments grow
 * to fill their track, and a row gives them no bound) and puts it at the END of its line with `marginStart: auto`, so a
 * wrapped switch lands where it sits at default size, the same as web's `ms-auto`. The test renderer has no layout, so
 * this proves the STRUCTURE (the width and the auto margin reach the view); the end position itself is proven on a
 * device by T4. Mutation lens: drop either property and a row fails.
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
