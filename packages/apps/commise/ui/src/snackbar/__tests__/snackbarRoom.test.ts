/**
 * The web room controller (plan 0014 U2, #642): the padding the bar takes, the room each scroller adds, and the reveal
 * of a focused control. jsdom lays nothing out, so every box and scroll metric here is stated by the test.
 *
 * Mutation lens: reveal on show only, share one room between scrollers, keep a unitless 0, drop the pointer rule or the
 * clear-of-the-previous-bar rule, and a test below fails.
 */
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import { reportResizeOf, resizeObserver } from '../../testing/resizeObserver.js';
import { createSnackbarRoom, type SnackbarRoom } from '../snackbarRoom.js';

/** An 800 px viewport; a 60 px bar 16 px above its foot, so the bar's block is 88 px. */
const VIEWPORT = 800;
const BAR_TOP = 724;
const BAR_HEIGHT = 60;

const boxAt = (top: number, bottom: number, left = 20, right = 300): DOMRect =>
    new DOMRect(left, top, right - left, bottom - top);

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
/** The drawn snackbar inside the bar's region. */
let frame: HTMLElement;
let room: SnackbarRoom;

const roomOf = (element: HTMLElement): string => element.style.getPropertyValue('--snackbar-room');

/** A button in `parent` at `top`, 40 px tall, whose `scrollIntoView` is recorded. */
const button = (parent: Element, top: number): HTMLButtonElement & { readonly scrolled: Mock } => {
    const scrolled = vi.fn();
    const control = Object.assign(document.createElement('button'), { scrolled });
    measured(control, () => boxAt(top, top + 40));
    control.scrollIntoView = scrolled;
    parent.append(control);

    return control;
};

const page = (content: number): HTMLElement => {
    scroller(root, content);
    const main = document.createElement('main');
    main.dataset['snackbarPage'] = '';
    document.body.prepend(main);

    return main;
};

const show = (height = BAR_HEIGHT): void => {
    room.update(bar, height);
};

beforeEach(() => {
    bar = document.createElement('div');
    frame = document.createElement('div');
    bar.append(frame);
    measured(bar, () => boxAt(BAR_TOP, BAR_TOP + BAR_HEIGHT, 0, 400));
    measured(frame, () => boxAt(BAR_TOP, BAR_TOP + BAR_HEIGHT, 16, 384));
    document.body.append(bar);
    room = createSnackbarRoom();
});

let errorWatch = new AbortController();

afterEach(() => {
    errorWatch.abort();
    errorWatch = new AbortController();
    room.dispose();
    resizeObserver.observed.clear();
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    // The metrics a test puts on the document element shadow jsdom's own: give those back.
    ['scrollTop', 'scrollHeight', 'clientHeight'].forEach((metric) => Reflect.deleteProperty(root, metric));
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

        expect(control.scrolled).toHaveBeenCalledWith(smooth);
    });

    it('jumps under reduced motion', () => {
        vi.stubGlobal('matchMedia', () => ({ matches: true }));
        const main = page(2000);
        const control = button(main, 700);
        show();
        control.focus();

        expect(control.scrolled).toHaveBeenCalledWith({ block: 'nearest', behavior: 'auto' });
    });

    it('brings the focused control into view when the bar is first measured over it', () => {
        const main = page(2000);
        const control = button(main, 700);
        control.focus();
        show();

        expect(control.scrolled).toHaveBeenCalledWith(smooth);
    });

    it('leaves a control clear of the bar where it is', () => {
        const main = page(2000);
        const control = button(main, 100);
        show();
        control.focus();

        expect(control.scrolled).not.toHaveBeenCalled();
    });

    it('never pulls back a control the cook scrolled under the bar, when the bar grows', () => {
        const main = page(2000);
        const control = button(main, 100);
        control.focus();
        show();
        measured(control, () => boxAt(720, 760));
        document.dispatchEvent(new Event('scroll'));
        show(BAR_HEIGHT + 40);

        expect(control.scrolled).not.toHaveBeenCalled();
    });

    it('does not move a control the pointer focused, and does move one focused by the keyboard', () => {
        const main = page(2000);
        const control = button(main, 700);
        const other = button(main, 100);
        show();
        control.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        control.focus();

        expect(control.scrolled).not.toHaveBeenCalled();

        control.blur();
        other.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        control.focus();

        expect(control.scrolled).toHaveBeenCalledTimes(1);

        control.blur();
        control.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        control.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true }));
        control.focus();

        expect(control.scrolled).toHaveBeenCalledTimes(2);
    });

    it('never moves the snackbar’s own control', () => {
        page(2000);
        const undo = button(bar, BAR_TOP);
        show();
        undo.focus();

        expect(undo.scrolled).not.toHaveBeenCalled();
    });
});

/** A second scroller of the page, marked as a region. */
const addRegion = (content: number): HTMLElement => {
    const region = document.createElement('div');
    region.dataset['snackbarRegion'] = '';
    scroller(region, content);
    document.body.append(region);

    return region;
};

const report = (node: Element): void => {
    reportResizeOf([node]);
};

const moveBar = (top: number): void => {
    measured(bar, () => boxAt(top, top + BAR_HEIGHT, 0, 400));
    measured(frame, () => boxAt(top, top + BAR_HEIGHT, 16, 384));
};

describe('snackbar room: a bar or a page that changes at the same height', () => {
    it('measures the bar where it is now, and reveals a control the move covered', () => {
        const main = page(2000);
        const control = button(main, 560);
        control.focus();
        show();

        expect(control.scrolled).not.toHaveBeenCalled();

        moveBar(580);
        show();

        expect(control.scrolled).toHaveBeenCalledTimes(1);
    });

    it('reveals a control a resize covered, and leaves one the cook had scrolled under the bar', () => {
        const main = page(2000);
        const control = button(main, 100);
        control.focus();
        show();
        measured(control, () => boxAt(720, 760));
        window.dispatchEvent(new Event('resize'));

        expect(control.scrolled).toHaveBeenCalledTimes(1);

        document.dispatchEvent(new Event('wheel'));
        document.dispatchEvent(new Event('scroll'));
        window.dispatchEvent(new Event('resize'));

        expect(control.scrolled).toHaveBeenCalledTimes(1);
    });

    it('gives the room to content that is replaced inside a page of the same height', () => {
        const main = page(400);
        const spinner = document.createElement('div');
        main.append(spinner);
        show();

        expect(roomOf(root)).toBe('0px');

        spinner.remove();
        const content = button(main, 720);
        scroller(root, 760);
        report(spinner);

        expect(resizeObserver.observed.has(content)).toBe(true);
        expect(roomOf(root)).toBe('88px');
    });

    it.each([
        ['with the bar showing', BAR_HEIGHT],
        ['with no bar', 0],
    ])('starts a new page element from no room, %s', (_name, height) => {
        const old = page(2000);
        const child = button(old, 100);
        Object.defineProperty(root, 'scrollTop', { configurable: true, writable: true, value: 2088 - VIEWPORT });
        show();
        room.update(bar, height);
        old.remove();
        scroller(root, 2000);
        const next = document.createElement('main');
        next.dataset['snackbarPage'] = '';
        document.body.prepend(next);
        let written = '';
        Object.defineProperty(root, 'scrollHeight', {
            configurable: true,
            get: () => {
                written = roomOf(root);

                return 2000;
            },
        });
        report(child);

        expect(written).toBe('0px');
    });

    it('keeps the held room through a new look at the same page', () => {
        const main = page(2000);
        const child = button(main, 100);
        Object.defineProperty(root, 'scrollTop', { configurable: true, writable: true, value: 2088 - VIEWPORT });
        show();
        room.update(bar, 0);
        report(child);

        expect(roomOf(root)).toBe('88px');
    });

    it('stops watching content once no bar shows and no room is held', () => {
        const main = page(2000);
        button(main, 100);
        show();
        room.update(bar, 0);

        expect(resizeObserver.observed.size).toBe(0);
    });
});

describe('snackbar room: what is page content', () => {
    it('reads a region scroll the room has not seen yet', () => {
        page(2000);
        show();
        const region = addRegion(2000);
        region.dispatchEvent(new Event('scroll'));

        expect(roomOf(region)).toBe('88px');
    });

    it('gives the document no room where no page is marked, as in cooking', () => {
        scroller(root, 2000);
        const region = addRegion(2000);
        show();

        expect(roomOf(root)).toBe('0px');
        expect(roomOf(region)).toBe('88px');
    });

    it('gives no room and no reveal to a focused control outside the page and every region', () => {
        page(400);
        const menuItem = button(document.body, 700);
        show();
        menuItem.focus();

        expect(menuItem.scrolled).not.toHaveBeenCalled();
        expect(roomOf(root)).toBe('0px');
    });

    it('keeps the document’s room free of a control that scrolls in a region', () => {
        page(400);
        const region = addRegion(400);
        button(region, 700).focus();
        show();

        expect(roomOf(region)).toBe('88px');
        expect(roomOf(root)).toBe('0px');
    });

    it('measures the bar across the drawn snackbar, not the full-width region', () => {
        const main = page(2000);
        const control = button(main, 700);
        measured(control, () => boxAt(700, 740, 386, 398));
        show();
        control.focus();

        expect(control.scrolled).not.toHaveBeenCalled();
    });
});

describe('snackbar room: what is a focus move', () => {
    it('does not pull back the control when the window regains focus', () => {
        const main = page(2000);
        const control = button(main, 100);
        show();
        control.focus();
        measured(control, () => boxAt(720, 760));
        document.dispatchEvent(new Event('scroll'));
        window.dispatchEvent(new Event('blur'));
        control.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

        expect(control.scrolled).not.toHaveBeenCalled();
    });

    it('forgets a press once a focus move has used it', () => {
        const main = page(2000);
        const control = button(main, 700);
        show();
        control.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        control.focus();
        control.blur();
        control.focus();

        expect(control.scrolled).toHaveBeenCalledTimes(1);
    });

    it('makes the room before it scrolls, so the last control has somewhere to go', () => {
        const main = page(400);
        const control = button(main, 700);
        let atScroll = '';
        control.scrollIntoView = vi.fn(() => {
            atScroll = roomOf(root);
        });
        show();
        root.style.setProperty('--snackbar-room', '0px');
        control.focus();

        expect(atScroll).toBe('88px');
    });
});

describe('snackbar room: listeners', () => {
    it('removes what listens for a focus move once the bar is gone', () => {
        page(2000);
        show();
        const removed = vi.spyOn(document, 'removeEventListener');
        room.update(bar, 0);

        expect(removed.mock.calls.map(([type]) => type)).toEqual(
            expect.arrayContaining(['focusin', 'pointerdown', 'pointercancel', 'keydown']),
        );
    });

    it('reads nothing on a resize or a focus move once the bar is gone and no room is held', () => {
        const main = page(2000);
        const region = addRegion(2000);
        show();
        region.remove();
        room.update(bar, 0);
        const read = vi.spyOn(root, 'scrollHeight', 'get');
        window.dispatchEvent(new Event('resize'));
        button(main, 100).focus();
        document.dispatchEvent(new Event('scroll'));

        expect(read).not.toHaveBeenCalled();
    });
});

describe('snackbar room: only the marked page is page content', () => {
    it('gives the document no room for an unmarked main under the bar', () => {
        scroller(root, 2000);
        const main = document.createElement('main');
        document.body.prepend(main);
        button(main, 720);
        show();

        expect(roomOf(root)).toBe('0px');
    });

    it('reveals a control once it is inside the marked page, and never before', () => {
        scroller(root, 400);
        const outside = button(document.body, 700);
        show();
        outside.focus();

        expect(outside.scrolled).not.toHaveBeenCalled();
        expect(roomOf(root)).toBe('0px');

        outside.blur();
        const main = page(400);
        const inside = button(main, 700);
        inside.focus();

        expect(inside.scrolled).toHaveBeenCalledTimes(1);
        expect(roomOf(root)).toBe('88px');
    });
});

describe('snackbar room: covered at the last look includes out of sight', () => {
    it('reveals a focused control that a rotation pushed below the fold', () => {
        const main = page(2000);
        const control = button(main, 100);
        control.focus();
        show();
        measured(control, () => boxAt(900, 940));
        window.dispatchEvent(new Event('resize'));

        expect(control.scrolled).toHaveBeenCalledTimes(1);
    });

    it('leaves alone a control the cook scrolled past the bar before a resize', () => {
        const main = page(2000);
        const control = button(main, 100);
        control.focus();
        show();
        measured(control, () => boxAt(900, 940));
        document.dispatchEvent(new Event('scroll'));
        window.dispatchEvent(new Event('resize'));

        expect(control.scrolled).not.toHaveBeenCalled();
    });

    it('does not pull a control that was off screen before the first show', () => {
        const main = page(2000);
        const control = button(main, 900);
        control.focus();
        show();

        expect(control.scrolled).not.toHaveBeenCalled();
    });

    it('keeps a control it is smoothly revealing uncovered while the bar grows', () => {
        const main = page(2000);
        const control = button(main, 700);
        show();
        control.focus();
        // The smooth scroll's own events, mid way.
        document.dispatchEvent(new Event('scroll'));
        show(BAR_HEIGHT + 40);

        expect(control.scrolled).toHaveBeenCalledTimes(2);
    });

    it.each(['wheel', 'touchstart', 'pointerdown', 'keydown'])(
        'records the scroll again once the cook acts: %s',
        (act) => {
            const main = page(2000);
            const control = button(main, 700);
            show();
            control.focus();
            document.dispatchEvent(new Event(act));
            document.dispatchEvent(new Event('scroll'));
            show(BAR_HEIGHT + 40);

            expect(control.scrolled).toHaveBeenCalledTimes(1);
        },
    );

    it('records a scroll inside a scroller that is not a region', () => {
        const main = page(2000);
        const carousel = document.createElement('div');
        main.append(carousel);
        const control = button(carousel, 100);
        control.focus();
        show();
        measured(control, () => boxAt(720, 760));
        carousel.dispatchEvent(new Event('scroll'));
        show(BAR_HEIGHT + 40);

        expect(control.scrolled).not.toHaveBeenCalled();
    });

    it('forgets a press and a window blur when the bar leaves', () => {
        const main = page(2000);
        const control = button(main, 700);
        show();
        control.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        window.dispatchEvent(new Event('blur'));
        room.update(bar, 0);
        show();
        control.focus();

        expect(control.scrolled).toHaveBeenCalledTimes(1);
    });

    it('does not move a control the pointer focused when the bar then grows', () => {
        const main = page(2000);
        const control = button(main, 700);
        show();
        control.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        control.focus();
        show(BAR_HEIGHT + 40);

        expect(control.scrolled).not.toHaveBeenCalled();
    });

    it('treats a press on a child of the control as a pointer focus', () => {
        const main = page(2000);
        const control = button(main, 700);
        const icon = document.createElement('span');
        control.append(icon);
        show();
        icon.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        control.focus();

        expect(control.scrolled).not.toHaveBeenCalled();
    });

    it('reveals again after a reveal whose scroll left the control covered', () => {
        const main = page(2000);
        const control = button(main, 700);
        show();
        control.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        control.focus();
        control.blur();
        control.focus();
        window.dispatchEvent(new Event('resize'));

        expect(control.scrolled).toHaveBeenCalledTimes(2);
    });

    it('releases held room on a resize after the bar left', () => {
        page(2000);
        Object.defineProperty(root, 'scrollTop', { configurable: true, writable: true, value: 2088 - VIEWPORT });
        show();
        room.update(bar, 0);
        root.scrollTop = 0;
        window.dispatchEvent(new Event('resize'));

        expect(roomOf(root)).toBe('0px');
    });

    it('reads the content of every marked page', () => {
        page(400);
        const second = document.createElement('main');
        second.dataset['snackbarPage'] = '';
        document.body.append(second);
        button(second, 720);
        scroller(root, 400);
        show();

        expect(roomOf(root)).toBe('88px');
    });
});

describe('snackbar room: content that changes is not a move by the cook or the bar', () => {
    it('does not follow a control its own content pushed below the fold, then or on a later resize', () => {
        const main = page(2000);
        const control = button(main, 560);
        control.focus();
        show();
        measured(control, () => boxAt(900, 940));
        report(control);
        window.dispatchEvent(new Event('resize'));

        expect(control.scrolled).not.toHaveBeenCalled();
    });

    it('does reveal a control that its content pushed under the bar', () => {
        const main = page(2000);
        const control = button(main, 560);
        control.focus();
        show();
        measured(control, () => boxAt(720, 760));
        report(control);

        expect(control.scrolled).toHaveBeenCalledTimes(1);
    });
});

describe('snackbar room: a control the cook scrolled away stays away', () => {
    it.each([
        ['above the window', () => boxAt(-60, -20)],
        ['below the fold, beside the bar', () => boxAt(900, 940, 386, 398)],
    ])('leaves a control %s alone when a resize then moves it under the bar', (_name, scrolledTo) => {
        const main = page(2000);
        const control = button(main, 100);
        control.focus();
        show();
        measured(control, scrolledTo);
        document.dispatchEvent(new Event('scroll'));
        measured(control, () => boxAt(720, 760));
        window.dispatchEvent(new Event('resize'));

        expect(control.scrolled).not.toHaveBeenCalled();
    });
});

describe('snackbar room: what is watched and forgotten', () => {
    it('does not observe again what it already observes', () => {
        const main = page(2000);
        button(main, 100);
        show();
        const observe = vi.spyOn(globalThis.ResizeObserver.prototype, 'observe');
        window.dispatchEvent(new Event('resize'));

        expect(observe).not.toHaveBeenCalled();
    });

    it('observes the content of a region', () => {
        page(2000);
        const child = button(addRegion(2000), 100);
        show();

        expect(resizeObserver.observed.has(child)).toBe(true);
    });

    it('forgets a window blur when the bar leaves', () => {
        const main = page(2000);
        const control = button(main, 100);
        control.focus();
        show();
        window.dispatchEvent(new Event('blur'));
        room.update(bar, 0);
        show();
        measured(control, () => boxAt(720, 760));
        control.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

        expect(control.scrolled).toHaveBeenCalledTimes(1);
    });

    it('forgets a reveal in progress when the bar leaves', () => {
        const main = page(2000);
        const control = button(main, 700);
        show();
        control.focus();
        room.update(bar, 0);
        measured(control, () => boxAt(100, 140));
        show();
        measured(control, () => boxAt(720, 760));
        document.dispatchEvent(new Event('scroll'));
        show(BAR_HEIGHT + 40);

        expect(control.scrolled).toHaveBeenCalledTimes(1);
    });

    it('removes the cook-act and window listeners once the bar is gone', () => {
        page(2000);
        show();
        const removed = vi.spyOn(document, 'removeEventListener');
        const removedFromWindow = vi.spyOn(window, 'removeEventListener');
        room.update(bar, 0);

        expect(removed.mock.calls.map(([type]) => type)).toEqual(expect.arrayContaining(['wheel', 'touchstart']));
        expect(removedFromWindow.mock.calls.map(([type]) => type)).toContain('blur');
    });

    it('stops listening to scrolls once a scroll releases the held room', () => {
        page(2000);
        Object.defineProperty(root, 'scrollTop', { configurable: true, writable: true, value: 2088 - VIEWPORT });
        show();
        room.update(bar, 0);
        root.scrollTop = 0;
        document.dispatchEvent(new Event('scroll'));
        const read = vi.spyOn(root, 'scrollTop', 'get');
        document.dispatchEvent(new Event('scroll'));

        expect(roomOf(root)).toBe('0px');
        expect(read).not.toHaveBeenCalled();
    });
});

describe('snackbar room: a second bar starts afresh', () => {
    it.each([
        ['above the window', () => boxAt(-60, -20)],
        ['below the fold', () => boxAt(900, 940)],
    ])('reveals a covered control that was %s when the first bar left', (_name, scrolledTo) => {
        const main = page(2000);
        const control = button(main, 100);
        control.focus();
        show();
        measured(control, scrolledTo);
        document.dispatchEvent(new Event('scroll'));
        room.update(bar, 0);
        measured(control, () => boxAt(730, 770));
        show();

        expect(control.scrolled).toHaveBeenCalledTimes(1);
    });
});

describe('snackbar room: it touches the document’s listeners only when that changes', () => {
    it('adds and removes nothing while no bar has shown', () => {
        const added = vi.spyOn(document, 'addEventListener');
        const removed = vi.spyOn(document, 'removeEventListener');
        page(2000);
        room.update(bar, 0);
        room.update(bar, 0);

        expect([...added.mock.calls, ...removed.mock.calls]).toEqual([]);
    });
});

/** What a document or window listener threw: jsdom reports it as a window `error`, never to the caller. */
const listenerErrors = (): unknown[] => {
    const seen: unknown[] = [];
    window.addEventListener(
        'error',
        (event) => {
            seen.push(event.error);
            event.preventDefault();
        },
        { signal: errorWatch.signal },
    );

    return seen;
};

const stopped = (target: Element, type: string): void => {
    target.addEventListener(type, (event) => {
        event.stopPropagation();
    });
    target.dispatchEvent(new Event(type, { bubbles: true }));
};

describe('snackbar room: nothing drawn, nothing focused', () => {
    it('reads no bar from a region that draws nothing yet', () => {
        const main = page(400);
        button(main, 700).focus();
        const empty = document.createElement('div');
        measured(empty, () => boxAt(BAR_TOP, BAR_TOP + BAR_HEIGHT, 0, 400));
        document.body.append(empty);
        room.update(empty, BAR_HEIGHT);

        expect(roomOf(root)).toBe('0px');
    });

    it('gives a short page no room for a focused control the bar does not cover', () => {
        const main = page(400);
        button(main, 100).focus();
        show();

        expect(roomOf(root)).toBe('0px');
    });

    it('records nothing when focus leaves the page while a reveal is scrolling', () => {
        const main = page(2000);
        const control = button(main, 700);
        show();
        control.focus();
        const errors = listenerErrors();
        button(document.body, 100).focus();

        expect(errors).toEqual([]);
    });

    it('survives a resize after the control it was not revealing lost focus', () => {
        const main = page(2000);
        const control = button(main, 100);
        control.focus();
        show();
        measured(control, () => boxAt(720, 760));
        document.dispatchEvent(new Event('scroll'));
        control.blur();
        const errors = listenerErrors();
        window.dispatchEvent(new Event('resize'));

        expect(errors).toEqual([]);
    });

    it('survives a press outside the page followed by focus there', () => {
        page(2000);
        const header = button(document.body, 100);
        show();
        const errors = listenerErrors();
        header.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        header.focus();

        expect(errors).toEqual([]);
    });

    it('works where there is no ResizeObserver, from show to release', () => {
        vi.stubGlobal('ResizeObserver', undefined);
        room.dispose();
        room = createSnackbarRoom();
        const main = page(400);
        button(main, 100);

        expect(() => {
            show();
            room.update(bar, 0);
        }).not.toThrow();
    });
});

describe('snackbar room: the edges of the window', () => {
    it.each([
        ['ends at the top edge', boxAt(-40, 0)],
        ['starts at the bottom edge, beside the bar', boxAt(VIEWPORT, VIEWPORT + 40, 386, 398)],
    ])('does not pull back a control that %s at the last look', (_name, off) => {
        const main = page(2000);
        const control = button(main, 100);
        measured(control, () => off);
        control.focus();
        show();
        measured(control, () => boxAt(720, 760));
        window.dispatchEvent(new Event('resize'));

        expect(control.scrolled).not.toHaveBeenCalled();
    });
});

describe('snackbar room: what is held and watched', () => {
    it('starts a new page from no room when a region is read after the page', () => {
        const old = page(2000);
        const region = addRegion(400);
        const child = button(old, 100);
        Object.defineProperty(root, 'scrollTop', { configurable: true, writable: true, value: 2088 - VIEWPORT });
        show();
        old.remove();
        scroller(root, 2000);
        const next = document.createElement('main');
        next.dataset['snackbarPage'] = '';
        document.body.prepend(next);
        let written = '';
        Object.defineProperty(root, 'scrollHeight', {
            configurable: true,
            get: () => {
                written = roomOf(root);

                return 2000;
            },
        });
        report(child);

        expect(region.isConnected).toBe(true);
        expect(written).toBe('0px');
    });

    it('gives no room to a scrolling box of the page that is not a region', () => {
        const main = page(2000);
        const carousel = document.createElement('div');
        scroller(carousel, 2000);
        main.append(carousel);
        show();
        carousel.dispatchEvent(new Event('scroll'));

        expect(roomOf(carousel)).toBe('');
    });

    it('stops listening when a resize releases the last room', () => {
        page(2000);
        Object.defineProperty(root, 'scrollTop', { configurable: true, writable: true, value: 2088 - VIEWPORT });
        show();
        room.update(bar, 0);
        root.scrollTop = 0;
        const removed = vi.spyOn(document, 'removeEventListener');
        window.dispatchEvent(new Event('resize'));

        expect(removed).toHaveBeenCalledWith('scroll', expect.any(Function), true);
    });

    it('watches the same content again at the next show', () => {
        const main = page(400);
        const child = button(main, 100);
        show();
        room.update(bar, 0);
        show();

        expect(resizeObserver.observed.has(child)).toBe(true);
    });
});

describe('snackbar room: events a page stops from bubbling', () => {
    it('still follows a focus move', () => {
        const main = page(2000);
        const control = button(main, 700);
        control.addEventListener('focusin', (event) => {
            event.stopPropagation();
        });
        show();
        control.focus();

        expect(control.scrolled).toHaveBeenCalledTimes(1);
    });

    it('still sees a press', () => {
        const main = page(2000);
        const control = button(main, 700);
        show();
        stopped(control, 'pointerdown');
        control.focus();

        expect(control.scrolled).not.toHaveBeenCalled();
    });

    it.each(['pointercancel', 'keydown'])('still ends a press: %s', (type) => {
        const main = page(2000);
        const control = button(main, 700);
        show();
        control.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        stopped(control, type);
        control.focus();

        expect(control.scrolled).toHaveBeenCalledTimes(1);
    });

    it.each(['wheel', 'touchstart'])('still sees the cook act during a reveal: %s', (type) => {
        const main = page(2000);
        const control = button(main, 700);
        show();
        control.focus();
        stopped(control, type);
        document.dispatchEvent(new Event('scroll'));
        show(BAR_HEIGHT + 40);

        expect(control.scrolled).toHaveBeenCalledTimes(1);
    });
});

describe('snackbar room: a bar that only grows keeps what it remembers', () => {
    it('keeps a press through a taller bar', () => {
        const main = page(2000);
        const control = button(main, 700);
        show();
        control.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        show(BAR_HEIGHT + 20);
        control.focus();

        expect(control.scrolled).not.toHaveBeenCalled();
    });

    it('keeps the window’s blur through a taller bar', () => {
        const main = page(2000);
        const control = button(main, 100);
        control.focus();
        show();
        measured(control, () => boxAt(720, 760));
        document.dispatchEvent(new Event('scroll'));
        window.dispatchEvent(new Event('blur'));
        show(BAR_HEIGHT + 40);
        control.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

        expect(control.scrolled).not.toHaveBeenCalled();
    });
});

describe('snackbar room: a region is a scroller of its own', () => {
    it('reveals a control in a region outside any marked page', () => {
        page(400);
        const region = addRegion(400);
        const control = button(region, 700);
        control.focus();
        show();

        expect(control.scrolled).toHaveBeenCalledTimes(1);
    });

    it('lets go of the old page’s room when the page is replaced after the bar left', () => {
        const old = page(2000);
        Object.defineProperty(root, 'scrollTop', { configurable: true, writable: true, value: 2088 - VIEWPORT });
        show();
        room.update(bar, 0);
        old.remove();
        const next = document.createElement('main');
        next.dataset['snackbarPage'] = '';
        document.body.prepend(next);
        document.dispatchEvent(new Event('scroll'));

        expect(roomOf(root)).toBe('0px');
    });
});
