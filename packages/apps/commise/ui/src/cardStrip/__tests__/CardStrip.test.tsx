import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createPortal } from 'react-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CardStrip } from '../CardStrip.js';
import { CardStripItem } from '../CardStripItem.js';
import { CardStripWide } from '../CardStripWide.js';

/**
 * The web `CardStrip` (`plans/0006-r2`, D1): one named list, laid out by CSS alone, whose one focus handler brings the
 * whole card into view sideways. jsdom lays nothing out, so the layout is pinned by the classes that make it.
 */
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

/** jsdom keeps no input modality, so a control says itself whether a keyboard focused it. */
function setFocusVisible(element: HTMLElement, visible: boolean): void {
    Object.defineProperty(element, 'matches', {
        configurable: true,
        value: (selector: string) =>
            selector === ':focus-visible' ? visible : Element.prototype.matches.call(element, selector),
    });
}

function mount() {
    render(
        <CardStrip label="Pick up where you left off">
            <CardStripItem>
                <button type="button">First</button>
            </CardStripItem>
            <CardStripItem>
                <button type="button">Second</button>
                {createPortal(<button type="button">Menu</button>, document.body)}
            </CardStripItem>
            <CardStripWide>
                <button type="button">Show all</button>
            </CardStripWide>
        </CardStrip>,
    );
    const list = screen.getByRole('list', { name: 'Pick up where you left off' });
    const scrollTo = vi.fn();
    list.scrollTo = scrollTo;
    // The cards' places: 16 px of room, then cards 276 px apart.
    Array.from(list.children).forEach((item, index) => {
        Object.defineProperty(item, 'offsetLeft', { value: 16 + index * 276 });
    });

    for (const button of screen.getAllByRole('button')) {
        setFocusVisible(button, true);
    }

    return { list, scrollTo, items: screen.getAllByRole('listitem') };
}

const classesOf = (element: Element | undefined): string[] => element?.className.split(' ') ?? [];

describe('CardStrip (web)', () => {
    it('is one named list of its items, with no tab stop of its own', () => {
        const { list, items } = mount();

        expect(items).toHaveLength(3);
        expect(list.hasAttribute('tabindex')).toBe(false);
    });

    it('scrolls sideways below the regular width, one card for each swipe', () => {
        const { list, items } = mount();

        expect(classesOf(list)).toEqual(
            expect.arrayContaining([
                'overflow-x-auto',
                'snap-x',
                'snap-mandatory',
                'gap-3',
                '-mx-4',
                'px-4',
                'scroll-px-4',
                '-my-2',
                'py-2',
            ]),
        );
        // The page's gutter at each window width: the strip reaches over it and keeps the same room inside.
        expect(classesOf(list)).toEqual(
            expect.arrayContaining([
                '-mx-4',
                'px-4',
                'scroll-px-4',
                'medium:-mx-6',
                'medium:px-6',
                'medium:scroll-px-6',
                'nav:-mx-8',
                'nav:px-8',
                'nav:scroll-px-8',
            ]),
        );
        expect(classesOf(items[0])).toEqual(
            expect.arrayContaining([
                // `grid` stretches the card to the height of its row, so the feet of a row stand on one line.
                'grid',
                'snap-start',
                'snap-always',
                'basis-[calc(100%-24px)]',
                'only:basis-full',
                'shrink-0',
            ]),
        );
    });

    it('is a grid of two columns, then three, from the same list', () => {
        const { list, items } = mount();

        expect(classesOf(list)).toEqual(
            expect.arrayContaining([
                '@regular/main:grid',
                '@regular/main:grid-cols-2',
                '@regular/main:gap-4',
                '@regular/main:mx-0',
                '@regular/main:my-0',
                '@regular/main:p-0',
                '@regular/main:overflow-visible',
                '@regular/main:snap-none',
                '@wide/main:grid-cols-3',
                '@wide/main:gap-6',
            ]),
        );
        expect(classesOf(items[2])).toContain('@regular/main:col-span-full');
        expect(classesOf(items[0])).not.toContain('@regular/main:col-span-full');
    });

    it('brings the whole card of the focused control into view, sideways only', () => {
        const { scrollTo } = mount();

        fireEvent.focus(screen.getByRole('button', { name: 'Second' }));

        expect(scrollTo).toHaveBeenCalledWith({ left: 276, behavior: 'smooth' });
    });

    // A scroll on mouse down would move the button from under the pointer, and the click would be lost.
    it('does not scroll for a focus that a pointer gave', () => {
        const { scrollTo } = mount();
        const button = screen.getByRole('button', { name: 'Second' });
        setFocusVisible(button, false);

        fireEvent.focus(button);

        expect(scrollTo).not.toHaveBeenCalled();
    });

    it('jumps with reduced motion', () => {
        vi.stubGlobal('matchMedia', () => ({ matches: true }));
        const { scrollTo } = mount();

        fireEvent.focus(screen.getByRole('button', { name: 'Second' }));

        expect(scrollTo).toHaveBeenCalledWith({ left: 276, behavior: 'auto' });
    });

    // A card's menu is a portal: its focus bubbles through React to the list, but it is in no item of the page.
    it('does not scroll for a control that is not inside a card', () => {
        const { scrollTo } = mount();

        fireEvent.focus(screen.getByRole('button', { name: 'Menu' }));

        expect(scrollTo).not.toHaveBeenCalled();
    });
});
