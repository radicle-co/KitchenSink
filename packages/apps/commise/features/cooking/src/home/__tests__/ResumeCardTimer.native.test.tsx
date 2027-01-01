import { render } from '@commise/ui/testing/tamagui';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { ResumeCardTimer } from '../ResumeCardTimer.native.js';
import { makeTimerView } from '../__fixtures__/makeTimerView.js';

describe('what stands in the row of a native card timer (D222)', () => {
    afterEach(cleanup);

    const roast = { name: 'Roast', note: undefined };

    it.each([
        ['beside the time', { beside: roast, below: undefined }, true],
        ['under the row', { beside: undefined, below: roast }, false],
    ])('draws a name %s, and the count stays in the row', (_case, words, inRow) => {
        render(<ResumeCardTimer timer={makeTimerView(words)} />);
        const row = screen.getByText('43 min').parentElement;

        expect(row?.contains(screen.getByText('2 timers'))).toBe(true);
        expect(row?.contains(screen.getByText('Roast'))).toBe(inRow);
    });
});
