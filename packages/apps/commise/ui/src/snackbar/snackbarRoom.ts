/**
 * @module @commise/ui/snackbar — the web half of the room the page makes for the snackbar (plan 0014, #642, WCAG
 * 2.4.11): it measures, `snackbarCover` decides. The document and every `[data-snackbar-region]` are scrollers, each
 * with its own room.
 *
 * A focused control of the page is revealed when it was clear at the last look and the bar covers it now. One the cook
 * scrolled under the bar was covered at the last look, so it stays. Only page content counts: a control in a region or
 * in a `[data-snackbar-page]`, never one in a portalled menu or the page's chrome.
 *
 * It writes `--snackbar-block` on the document element (the padding the bar takes) and `--snackbar-room` on each
 * scroller (the space added at its end), always as `<n>px`.
 *
 * @pattern Mediator — one controller between the measured bar and the page's scrollers
 */
import { scrollBehaviorOf } from '../motion/scrollBehaviorOf.js';
import { blockOf, coveredByBar, needsClearance, nextSnackbarRoom, type CoverRect } from './snackbarCover.js';

/** The attribute that makes an element a scroller of its own. */
const REGION = '[data-snackbar-region]';

/** The attribute on the element whose content the document scrolls. */
const PAGE = '[data-snackbar-page]';

/** The controller one host holds. */
export interface SnackbarRoom {
    /**
     * The bar as it now stands: its region element, its height (0 when nothing is drawn) and how many times the page's
     * chrome has registered or left, which is how a page change shows.
     */
    readonly update: (region: HTMLElement | null, height: number, pages?: number) => void;
    /** Removes the listeners and every value written. */
    readonly dispose: () => void;
}

/** The scroller an element scrolls in, or `null` where it is not page content. */
const scrollerOf = (element: Element): HTMLElement | null =>
    element.closest<HTMLElement>(REGION) ??
    (element.closest(PAGE) === null ? null : element.ownerDocument.documentElement);

/**
 * A room controller for one snackbar host.
 *
 * @returns The controller.
 * @sideEffect Holds each scroller's room, reads layout, writes CSS variables, scrolls a covered focused control into
 *     view, and listens to the document while a bar shows or room is held.
 */
export function createSnackbarRoom(): SnackbarRoom {
    const held = new Map<HTMLElement, number>();
    let region: HTMLElement | null = null;
    let height = 0;
    let seenPages = 0;
    let under: Element | null = null;
    let pressed: Node | null = null;
    let away: Element | null = null;

    /** The bar's box as measured now: the region's height at the foot, across the drawn snackbar's width. */
    const barBox = (): CoverRect | null => {
        const drawn = region?.firstElementChild;

        if (region === null || drawn === null || drawn === undefined || height <= 0) {
            return null;
        }

        const { top, bottom } = region.getBoundingClientRect();
        const { left, right } = drawn.getBoundingClientRect();

        return { top, bottom, left, right };
    };

    /** The focused control of the page, unless nothing is focused or it is the snackbar's own. */
    const focused = (): HTMLElement | null => {
        const active = document.activeElement;

        return active instanceof HTMLElement && region?.contains(active) !== true && scrollerOf(active) !== null
            ? active
            : null;
    };

    const isUnder = (control: HTMLElement): boolean => {
        const bar = barBox();

        return bar !== null && needsClearance(control.getBoundingClientRect(), bar);
    };

    /** Records whether the bar covers the focused control now. */
    const look = (): void => {
        const control = focused();
        under = control !== null && isUnder(control) ? control : null;
    };

    const evaluate = (scroller: HTMLElement): void => {
        const bar = barBox();
        const control = focused();
        const isDocument = scroller === document.documentElement;
        const pages = isDocument ? [...document.querySelectorAll(PAGE)] : [scroller];
        const next =
            pages.length === 0
                ? 0
                : nextSnackbarRoom({
                      held: held.get(scroller) ?? 0,
                      block: blockOf(height),
                      offset: scroller.scrollTop,
                      viewport: scroller.clientHeight,
                      contentHeight: scroller.scrollHeight,
                      controlCovered: control !== null && scrollerOf(control) === scroller && isUnder(control),
                      contentCovered:
                          bar !== null &&
                          pages
                              .flatMap((page) => [...page.children])
                              .some((child) => coveredByBar(child.getBoundingClientRect(), bar)),
                  });

        held.set(scroller, next);
        scroller.style.setProperty('--snackbar-room', `${String(next)}px`);
    };

    const evaluateAll = (): void => {
        [...held.keys()].filter((scroller) => !scroller.isConnected).forEach((scroller) => held.delete(scroller));
        [document.documentElement, ...document.querySelectorAll<HTMLElement>(REGION)].forEach(evaluate);
    };

    const reveal = (control: HTMLElement): void => {
        const scroller = scrollerOf(control);

        if (scroller !== null) {
            // The room first: without it the last control of a page has nowhere to scroll to.
            evaluate(scroller);
            control.scrollIntoView({ block: 'nearest', behavior: scrollBehaviorOf() });
            under = null;
        }
    };

    /** After the bar or the page changed: reveals a control that was clear at the last look. */
    const revealIfNewlyCovered = (): void => {
        const control = focused();

        if (control !== null && control !== under && isUnder(control)) {
            reveal(control);
        } else {
            look();
        }
    };

    const onScroll = (event: Event): void => {
        const { target } = event;
        const scroller =
            target === document
                ? document.documentElement
                : target instanceof HTMLElement && target.matches(REGION)
                  ? target
                  : null;

        if (scroller !== null) {
            evaluate(scroller);
            look();
            listen();
        }
    };

    const onResize = (): void => {
        evaluateAll();
        revealIfNewlyCovered();
    };

    // A press moves focus to what is pressed, and scrolling it then would move it from under the pointer.
    const onPointerDown = (event: Event): void => {
        pressed = event.target instanceof Node ? event.target : null;
    };
    const onPressEnd = (): void => {
        pressed = null;
    };
    // A window that regains focus says `focusin` for the control it left, which is no focus move.
    const onWindowBlur = (): void => {
        away = document.activeElement;
    };
    const onFocusIn = (event: Event): void => {
        const returning = event.target === away;
        const control = focused();
        const byPointer = control !== null && pressed !== null && control.contains(pressed);
        away = null;
        pressed = null;

        if (!returning && !byPointer && control !== null && isUnder(control)) {
            reveal(control);
        } else {
            look();
        }
    };

    const toggle = (on: boolean, type: string, listener: (event: Event) => void): void => {
        if (on) {
            document.addEventListener(type, listener, true);
        } else {
            document.removeEventListener(type, listener, true);
        }
    };

    /** Listens for what can change an answer, and only while there is one to change. */
    function listen(): void {
        const showing = height > 0;
        const holding = showing || [...held.values()].some((room) => room > 0);

        toggle(holding, 'scroll', onScroll);
        toggle(showing, 'focusin', onFocusIn);
        toggle(showing, 'pointerdown', onPointerDown);
        toggle(showing, 'pointercancel', onPressEnd);
        toggle(showing, 'keydown', onPressEnd);

        if (showing) {
            window.addEventListener('blur', onWindowBlur);
        } else {
            window.removeEventListener('blur', onWindowBlur);
        }

        if (holding) {
            window.addEventListener('resize', onResize);
        } else {
            window.removeEventListener('resize', onResize);
        }
    }

    return {
        update: (nextRegion, nextHeight, pages = seenPages) => {
            // With no bar, a new page has none of the content that held the room.
            if (nextHeight === 0 && pages !== seenPages) {
                held.clear();
            }

            seenPages = pages;
            region = nextRegion;
            height = nextHeight;
            document.documentElement.style.setProperty('--snackbar-block', `${String(blockOf(height))}px`);
            evaluateAll();
            revealIfNewlyCovered();
            listen();
        },
        dispose: () => {
            height = 0;
            under = null;
            const scrollers = [...held.keys()];
            held.clear();
            listen();
            scrollers.forEach((scroller) => scroller.style.removeProperty('--snackbar-room'));
            document.documentElement.style.removeProperty('--snackbar-block');
        },
    };
}
