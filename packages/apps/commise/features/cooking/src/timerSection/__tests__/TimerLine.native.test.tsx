import { role } from '@commise/ui/colors';
import { render, resolvedStyle } from '@commise/ui/testing/tamagui';
import { cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { htmlElementOf } from '../../__fixtures__/htmlElementOf.js';
import { TimerLine } from '../TimerLine.native.js';

afterEach(cleanup);

describe('TimerLine (native)', () => {
    it.each(['progressFill', 'lineControl', 'ringing'] as const)('fills the share that is left in %s', (fill) => {
        const { container } = render(<TimerLine fraction={0.25} fill={fill} />);
        const bar = htmlElementOf(htmlElementOf(container.querySelector('div[aria-hidden="true"]')).firstElementChild);

        expect(resolvedStyle(bar, 'width')).toBe('25%');
        expect(resolvedStyle(bar, 'backgroundColor')).toBe(role[fill]);
    });
});
