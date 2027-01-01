/**
 * The dock's ground and the end page's column on web (D202). jsdom lays nothing out, so these rows hold which rule each
 * part takes; designer2's pictures hold the look.
 *
 * Mutation lens: drop the ground behind the dock, forget the ground beyond the recipe column, pad the end title twice, or
 * give the end page the recipe column's width, and a row fails.
 */
import { createFocusRequestStore, FocusRequestProvider } from '@commise/ui/focus-request';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { CookingDock } from '../CookingDock.js';
import { CookingEndReading } from '../CookingEndReading.js';
import { PAGE_CLASS } from '../pageLayout.js';

afterEach(cleanup);

describe('the ground behind the dock', () => {
    it.each([
        ['paperCalm', 'var(--color-paper-calm)'],
        ['readingGround', 'var(--color-reading-ground)'],
    ] as const)('lies behind its round corners, with %s beyond the recipe column', (beyond, colour) => {
        const { container } = render(
            <CookingDock ground="paperRaised" beyond={beyond}>
                <button type="button">Next step</button>
            </CookingDock>,
        );
        const behind = container.firstElementChild as HTMLElement;

        expect(behind.className).toBe(PAGE_CLASS.behindDock);
        expect(behind.style.getPropertyValue('--behind-beyond')).toBe(colour);
        expect(behind.querySelector('[data-cooking-foot]')).not.toBeNull();
    });
});

describe('the end page', () => {
    it('takes no top pad beyond the space above a step', () => {
        expect(PAGE_CLASS.end).not.toMatch(/(?:^|[ :])(?:py|pt)-/u);
    });

    it('stands in a column of its own, as wide as the page', () => {
        render(
            <FocusRequestProvider store={createFocusRequestStore()}>
                <CookingEndReading label="Roast">Done</CookingEndReading>
            </FocusRequestProvider>,
        );

        expect(screen.getByText('Done').closest('[class*="704"]')).toBeNull();
    });
});
