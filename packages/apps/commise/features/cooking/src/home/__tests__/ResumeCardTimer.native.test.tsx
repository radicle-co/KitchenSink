import { render } from '@commise/ui/testing/tamagui';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { ResumeCardTimer } from '../ResumeCardTimer.native.js';
import { makeTimerView } from '../__fixtures__/makeTimerView.js';

describe('what stands in the row of a native card timer (D222)', () => {
    afterEach(cleanup);

    const roast = { name: 'Roast', note: undefined };

    it.each([
        ['beside the time', { beside: roast, below: undefined }, '43 minRoast2 timers'],
        ['under the row', { beside: undefined, below: roast }, '43 min2 timers'],
        [
            'with its note',
            { beside: { name: 'Roast', note: 'paused' }, below: undefined },
            '43 minRoast paused2 timers',
        ],
    ])('draws a name %s, and the count stays in the row', (_case, words, rowText) => {
        render(<ResumeCardTimer timer={makeTimerView(words)} />);
        expect(screen.getByText('43 min').parentElement?.textContent).toBe(rowText);
        expect(screen.getByText('Roast')).toBeDefined();
    });
});
