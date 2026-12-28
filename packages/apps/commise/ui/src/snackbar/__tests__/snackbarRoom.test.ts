/**
 * The web room controller (plan 0014 U2, #642): the padding the bar takes, the room each scroller adds, and the reveal
 * of a focused control. jsdom lays nothing out, so every box and scroll metric here is stated by the test.
 *
 * Mutation lens: reveal on show only, share one room between scrollers, keep a unitless 0, drop the pointer rule or the
 * clear-of-the-previous-bar rule, and a test below fails.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createSnackbarRoom, type SnackbarRoom } from '../snackbarRoom.js';

/** An 800 px viewport; a 60 px bar 16 px above its foot, so the bar's block is 88 px. */
const VIEWPORT = 800;
const BAR_TOP = 724;
const BAR_HEIGHT = 60;

const boxAt = (top: number, bottom: number, left = 20, right = 300): DOMRect =>
    ({ top, bottom, left, right, width: right - left, height: bottom - top }) as DOMRect;

const measured = (element: Element, box: () => DOMRect): void => {
    element.getBoundingClientRect = box;
};

/** A scroller's metrics: the content's own height, to which the room written on it is added. */
const scroller = (element: HTMLElement, content: number): void => {
    const room = (): number => Number.parseFloat(element.style.getPropertyValue('--snackbar-room')) || 0;

    Object.defineProperties(element, {
        clientHeight: { configurable: true, get: () => VIEWPORT },
        scrollHeight: { configurable: true, get: () => Math.max(VIEWPORT, content + room()) },
        scrollTop: { configurable: true, writable: true, value: 0 },
    });
};

const root = document.documentElement;
let bar: HTMLElement;
let room: SnackbarRoom;

const roomOf = (element: HTMLElement): string => element.style.getPropertyValue('--snackbar-room');

/** A button in `parent` at `top`, 40 px tall, whose `scrollIntoView` is recorded. */
const button = (parent: Element, top: number): HTMLButtonElement => {
    const control = document.createElement('button');
    measured(control, () => boxAt(top, top + 40));
    control.scrollIntoView = vi.fn();
    parent.append(control);

    return control;
};

const page = (content: number): HTMLElement => {
    scroller(root, content);
    const main = document.createElement('main');
    document.body.prepend(main);

    return main;
};

const show = (height = BAR_HEIGHT): void => {
    room.update(bar, height);
};

beforeEach(() => {
    bar = document.createElement('div');
    const frame = document.createElement('div');
    bar.append(frame);
    measured(bar, () => boxAt(BAR_TOP, BAR_TOP + BAR_HEIGHT, 0, 400));
    measured(frame, () => boxAt(BAR_TOP, BAR_TOP + BAR_HEIGHT, 16, 384));
    document.body.append(bar);
    room = createSnackbarRoom();
});

afterEach(() => {
    room.dispose();
    document.body.replaceChildren();
    vi.unstubAllGlobals();
});

describe('snackbar room: the values written', () => {
    it('writes both values with a unit, zero included', () => {
        page(2000);
        room.update(bar, 0);

        expect(root.style.getPropertyValue('--snackbar-block')).toBe('0px');
        expect(roomOf(root)).toBe('0px');
    });

    it('takes the bar, its gap and its clearance, and gives an overflowing page that room', () => {
        page(2000);
        show();

        expect(root.style.getPropertyValue('--snackbar-block')).toBe('88px');
        expect(roomOf(root)).toBe('88px');
    });

    it('gives a short page that ends above the bar no room', () => {
        const main = page(400);
        button(main, 100);
        show();

        expect(roomOf(root)).toBe('0px');
    });

    it('gives a short page whose content the bar covers the room, with focus elsewhere', () => {
        const main = page(760);
        button(main, 720);
        show();

        expect(roomOf(root)).toBe('88px');
    });

    it('gives a short page whose focused control is within the clearance of the bar the room', () => {
        const main = page(400);
        button(main, 679).focus();
        show();

        expect(roomOf(root)).toBe('88px');
    });

    it('takes everything back on dispose', () => {
        page(2000);
        show();
        room.dispose();

        expect(root.style.getPropertyValue('--snackbar-block')).toBe('');
        expect(roomOf(root)).toBe('');
    });
});

describe('snackbar room: release', () => {
    const release = (offset: number): void => {
        Object.defineProperty(root, 'scrollTop', { configurable: true, writable: true, value: offset });
        document.dispatchEvent(new Event('scroll'));
    };

    it('holds the room in view when the bar leaves, and lets it go once scrolled away', () => {
        page(2000);
        release(2088 - VIEWPORT);
        show();
        room.update(bar, 0);

        expect(root.style.getPropertyValue('--snackbar-block')).toBe('0px');
        expect(roomOf(root)).toBe('88px');

        release(100);

        expect(roomOf(root)).toBe('0px');
    });

    it('stops listening to scrolls once no room is held', () => {
        page(2000);
        show();
        room.update(bar, 0);
        const read = vi.spyOn(root, 'scrollTop', 'get');
        document.dispatchEvent(new Event('scroll'));

        expect(read).not.toHaveBeenCalled();
    });

    it('reads again when the window resizes', () => {
        const main = page(400);
        const control = button(main, 100);
        show();
        measured(control, () => boxAt(720, 760));
        window.dispatchEvent(new Event('resize'));

        expect(roomOf(root)).toBe('88px');
    });

    it('keeps one room per scroller: a region scroll does not release the page', () => {
        page(2000);
        const region = document.createElement('div');
        region.dataset['snackbarRegion'] = '';
        scroller(region, 2000);
        document.body.append(region);
        Object.defineProperty(root, 'scrollTop', { configurable: true, writable: true, value: 2088 - VIEWPORT });
        region.scrollTop = 2088 - VIEWPORT;
        show();
        room.update(bar, 0);

        expect(roomOf(root)).toBe('88px');
        expect(roomOf(region)).toBe('88px');

        region.scrollTop = 0;
        region.dispatchEvent(new Event('scroll'));

        expect(roomOf(region)).toBe('0px');
        expect(roomOf(root)).toBe('88px');
    });
});

describe('snackbar room: the reveal', () => {
    const smooth = { block: 'nearest', behavior: 'smooth' };

    it('brings a control that takes focus under the showing bar into view', () => {
        const main = page(2000);
        const control = button(main, 700);
        show();
        control.focus();

        expect(control.scrollIntoView).toHaveBeenCalledWith(smooth);
    });

    it('jumps under reduced motion', () => {
        vi.stubGlobal('matchMedia', () => ({ matches: true }));
        const main = page(2000);
        const control = button(main, 700);
        show();
        control.focus();

        expect(control.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', behavior: 'auto' });
    });

    it('brings the focused control into view when the bar is first measured over it', () => {
        const main = page(2000);
        const control = button(main, 700);
        control.focus();
        show();

        expect(control.scrollIntoView).toHaveBeenCalledWith(smooth);
    });

    it('leaves a control clear of the bar where it is', () => {
        const main = page(2000);
        const control = button(main, 100);
        show();
        control.focus();

        expect(control.scrollIntoView).not.toHaveBeenCalled();
    });

    it('never pulls back a control the cook scrolled under the bar, when the bar grows', () => {
        const main = page(2000);
        const control = button(main, 100);
        control.focus();
        show();
        measured(control, () => boxAt(720, 760));
        show(BAR_HEIGHT + 40);

        expect(control.scrollIntoView).not.toHaveBeenCalled();
    });

    it('does not move a control the pointer focused, and does move one focused by the keyboard', () => {
        const main = page(2000);
        const control = button(main, 700);
        const other = button(main, 100);
        show();
        control.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        control.focus();

        expect(control.scrollIntoView).not.toHaveBeenCalled();

        control.blur();
        other.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        control.focus();

        expect(control.scrollIntoView).toHaveBeenCalledTimes(1);

        control.blur();
        control.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        control.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true }));
        control.focus();

        expect(control.scrollIntoView).toHaveBeenCalledTimes(2);
    });

    it('never moves the snackbar’s own control', () => {
        page(2000);
        const undo = button(bar, BAR_TOP);
        show();
        undo.focus();

        expect(undo.scrollIntoView).not.toHaveBeenCalled();
    });
});
