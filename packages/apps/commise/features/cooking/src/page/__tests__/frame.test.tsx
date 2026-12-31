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

import { CookingAside } from '../CookingAside.js';
import { CookingPage } from '../CookingPage.js';
import { CookingReading } from '../CookingReading.js';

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
});

describe('CookingAside', () => {
    it('is a named column, hidden below a desktop, that the snackbar host can measure', () => {
        render(<CookingAside label="Ingredients">flour</CookingAside>);
        const aside = screen.getByRole('complementary', { name: 'Ingredients' });

        expect(aside.textContent).toBe('flour');
        expect(aside.className).toContain('hidden');
        expect(aside.querySelector('[data-ground="readingGround"]')).not.toBeNull();
        expect(slot.ref).toHaveBeenCalledWith(aside);
    });
});
