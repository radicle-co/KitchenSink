import { render } from '@commise/ui/testing/tamagui';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { ResumeCardTimer } from '../ResumeCardTimer.native.js';
import { makeTimerView } from '../__fixtures__/makeTimerView.js';

describe('the order of a native card timer (D222)', () => {
    afterEach(cleanup);

    it.each([
        [false, '43 minRoast2 timers'],
        [true, '43 min2 timersRoast'],
    ])('with the name below %s, reads "%s"', (nameBelow, words) => {
        const { container } = render(<ResumeCardTimer timer={makeTimerView({ nameBelow })} />);

        expect(screen.getByText('Roast')).toBeDefined();
        expect(container.textContent).toContain(words);
    });
});
