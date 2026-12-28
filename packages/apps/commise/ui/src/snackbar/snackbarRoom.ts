/**
 * @module @commise/ui/snackbar — the web half of the room the page makes for the snackbar (plan 0014, #642, WCAG
 * 2.4.11): it measures, `snackbarCover` decides. The document and every `[data-snackbar-region]` are scrollers, each
 * with its own room.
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

/** The controller one host holds. */
export interface SnackbarRoom {
    /** The bar as it is now measured: its region element and its height, 0 when nothing is drawn. */
    readonly update: (region: HTMLElement | null, height: number) => void;
    /** Removes the listeners and every value written. */
    readonly dispose: () => void;
}

/** The scroller an element scrolls in. */
const scrollerOf = (element: Element): HTMLElement =>
    element.closest<HTMLElement>(REGION) ?? element.ownerDocument.documentElement;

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
    let bar: CoverRect | null = null;
    let pressed: Node | null = null;

    /** The bar's box: the region's height at the foot, across the drawn snackbar's width. */
    const barBox = (): CoverRect | null => {
        const drawn = region?.firstElementChild;

        if (region === null || drawn === null || drawn === undefined || height <= 0) {
            return null;
        }

        const { top, bottom } = region.getBoundingClientRect();
        const { left, right } = drawn.getBoundingClientRect();

        return { top, bottom, left, right };
    };

    /** The focused control, unless nothing is focused or it is the snackbar's own. */
    const focused = (): HTMLElement | null => {
        const active = document.activeElement;

        return active instanceof HTMLElement && active !== document.body && region?.contains(active) !== true
            ? active
            : null;
    };

    const evaluate = (scroller: HTMLElement): void => {
        const control = focused();
        const content = scroller === document.documentElement ? document.querySelector('main') : scroller;
        const next = nextSnackbarRoom({
            held: held.get(scroller) ?? 0,
            block: blockOf(height),
            offset: scroller.scrollTop,
            viewport: scroller.clientHeight,
            contentHeight: scroller.scrollHeight,
            controlCovered:
                bar !== null &&
                control !== null &&
                scrollerOf(control) === scroller &&
                needsClearance(control.getBoundingClientRect(), bar),
            contentCovered:
                bar !== null &&
                [...(content?.children ?? [])].some((child) => coveredByBar(child.getBoundingClientRect(), bar!)),
        });

        held.set(scroller, next);
        scroller.style.setProperty('--snackbar-room', `${String(next)}px`);
    };

    const evaluateAll = (): void => {
        [...held.keys()].filter((scroller) => !scroller.isConnected).forEach((scroller) => held.delete(scroller));
        [document.documentElement, ...document.querySelectorAll<HTMLElement>(REGION)].forEach(evaluate);
    };

    const reveal = (control: HTMLElement): void => {
        // The room first: without it the last control of a page has nowhere to scroll to.
        evaluate(scrollerOf(control));
        control.scrollIntoView({ block: 'nearest', behavior: scrollBehaviorOf() });
    };

    const onScroll = (event: Event): void => {
        const { target } = event;
        const scroller = target === document ? document.documentElement : target;

        if (scroller instanceof HTMLElement && held.has(scroller)) {
            evaluate(scroller);
            listen();
        }
    };

    // A press moves focus to what is pressed, and scrolling it then would move it from under the pointer.
    const onPointerDown = (event: Event): void => {
        pressed = event.target as Node | null;
    };
    const onKeyDown = (): void => {
        pressed = null;
    };
    const onFocusIn = (): void => {
        const control = focused();
        const byPointer = control !== null && pressed !== null && control.contains(pressed);
        pressed = null;

        if (bar !== null && control !== null && !byPointer && needsClearance(control.getBoundingClientRect(), bar)) {
            reveal(control);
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
        toggle(showing, 'keydown', onKeyDown);

        if (holding) {
            window.addEventListener('resize', evaluateAll);
        } else {
            window.removeEventListener('resize', evaluateAll);
        }
    }

    return {
        update: (nextRegion, nextHeight) => {
            const previous = bar;
            const rose = blockOf(nextHeight) > blockOf(height);
            region = nextRegion;
            height = nextHeight;
            bar = barBox();
            document.documentElement.style.setProperty('--snackbar-block', `${String(blockOf(height))}px`);
            evaluateAll();
            listen();

            const control = focused();

            // Only a control that was clear of the previous bar: one the cook scrolled under it stays where it is.
            if (rose && bar !== null && control !== null) {
                const box = control.getBoundingClientRect();

                if (needsClearance(box, bar) && (previous === null || !needsClearance(box, previous))) {
                    reveal(control);
                }
            }
        },
        dispose: () => {
            height = 0;
            bar = null;
            const scrollers = [...held.keys()];
            held.clear();
            listen();
            scrollers.forEach((scroller) => scroller.style.removeProperty('--snackbar-room'));
            document.documentElement.style.removeProperty('--snackbar-block');
        },
    };
}
