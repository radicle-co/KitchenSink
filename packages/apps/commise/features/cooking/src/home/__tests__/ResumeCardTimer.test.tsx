import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { ResumeCardTimer } from '../ResumeCardTimer.js';
import { makeTimerView } from '../__fixtures__/makeTimerView.js';

describe('the order of a web card timer (D222)', () => {
    afterEach(cleanup);

    it.each([
        [false, ['Roast', '2 timers']],
        [true, ['2 timers', 'Roast']],
    ])('with the name below %s, reads %j', (nameBelow, words) => {
        render(<ResumeCardTimer timer={makeTimerView({ nameBelow })} />);
        const text = document.querySelector('[aria-hidden="true"]')?.textContent ?? '';

        expect(text.indexOf(words[0] ?? '')).toBeLessThan(text.indexOf(words[1] ?? ''));
        expect(screen.getByText('Roast').className.includes('basis-full')).toBe(nameBelow);
    });
});
