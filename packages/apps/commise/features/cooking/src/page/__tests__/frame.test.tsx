/**
 * The page, its reading area and its ingredients column on web.
 *
 * Mutation lens: lose the busy state, leave the notice out, leave a scroller unnamed or show the column below 1024, and a
 * row fails.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const slot = vi.hoisted(() => ({ ref: vi.fn() }));

vi.mock('../../useSlotRef.js', () => ({ useSlotRef: () => slot.ref }));
vi.mock('../../CookingNoticeSlot.js', () => ({ useCookingNotice: () => <p>Offline</p> }));

import { PAGE_CLASS } from '../pageLayout.js';
import { CookingBody } from '../CookingBody.js';
import { CookingAside } from '../CookingAside.js';
import { CookingPage } from '../CookingPage.js';
import { CookingReading } from '../CookingReading.js';
import { ComingBelow } from '../ComingBelow.js';
import { ComingBeside } from '../ComingBeside.js';

afterEach(cleanup);

describe('CookingPage', () => {
    it('is the main region, the notice first, around its children', () => {
        render(<CookingPage>body</CookingPage>);
        const main = screen.getByRole('main');

        expect(main.textContent).toBe('Offlinebody');
        expect(main.getAttribute('aria-busy')).toBeNull();
    });

    it('says it is busy while the recipe loads', () => {
        render(<CookingPage busy>body</CookingPage>);

        expect(screen.getByRole('main').getAttribute('aria-busy')).toBe('true');
    });
});

describe('CookingReading', () => {
    it('scrolls its areas and names the scroller', () => {
        const { container } = render(<CookingReading label="Step 2 of 6">words</CookingReading>);

        expect(container.textContent).toBe('words');
        expect(container.querySelector('.overflow-y-auto')).not.toBeNull();
    });

    it('is the step’s column, with the space above the step inside its scroller', () => {
        const { container } = render(<CookingReading label="Step 2 of 6">words</CookingReading>);

        expect(container.firstElementChild?.className).toBe(PAGE_CLASS.reading);
        expect(screen.getByText('words').className).toBe(PAGE_CLASS.aboveStep);
    });
});

describe('the two places of the coming steps', () => {
    it('are a scroller beside the step and a block under it', () => {
        const { container } = render(
            <>
                <ComingBeside label="Coming steps">beside</ComingBeside>
                <ComingBelow>below</ComingBelow>
            </>,
        );
        const [beside, below] = [...container.children];

        expect(beside.className).toBe(PAGE_CLASS.beside);
        expect(beside.querySelector('.overflow-y-auto')?.textContent).toBe('beside');
        expect(below.className).toBe(PAGE_CLASS.below);
        expect(below.textContent).toBe('below');
    });
});

/** jsdom lays nothing out: the heights make the content taller than its box, so the scroller takes its name. */
const overflow = (): void => {
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(100);
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(300);
};

describe('a scroller that overflows', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it.each([
        [
            'the reading area',
            <CookingReading key="reading" label="Step 2 of 6">
                words
            </CookingReading>,
            'Step 2 of 6',
        ],
        [
            'the column',
            <CookingAside key="aside" label="Ingredients" scrollerLabel="Ingredient list">
                flour
            </CookingAside>,
            'Ingredient list',
        ],
    ])('is named as a region: %s', (_name, part, label) => {
        overflow();
        render(part);

        expect(screen.getByRole('region', { name: label }).className).toContain('overflow-y-auto');
    });
});

describe('CookingAside', () => {
    it('is a named column, hidden below a desktop, that the snackbar host can measure', () => {
        render(
            <CookingAside label="Ingredients" scrollerLabel="Ingredient list">
                flour
            </CookingAside>,
        );
        const aside = screen.getByRole('complementary', { name: 'Ingredients' });

        expect(aside.textContent).toBe('flour');
        expect(aside.className).toContain('hidden');
        expect(aside.querySelector('[data-ground="readingGround"]')).not.toBeNull();
        expect(aside.querySelector('[data-ground="readingGround"] > div')?.className).toBe('p-[32px]');
        expect(slot.ref).toHaveBeenCalledWith(aside);
    });
});

describe('CookingBody', () => {
    it('is the row of the page around its children', () => {
        const { container } = render(
            <CookingBody>
                <span>step</span>
                <span>ingredients</span>
            </CookingBody>,
        );

        expect(container.textContent).toBe('stepingredients');
        expect(container.firstElementChild?.className).toBe(PAGE_CLASS.body);
    });
});
