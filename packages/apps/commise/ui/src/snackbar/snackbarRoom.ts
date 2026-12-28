/**
 * @module @commise/ui/snackbar — the web half of the room the page makes for the snackbar (plan 0014, #642, WCAG
 * 2.4.11): it measures, `snackbarCover` decides. The document and every `[data-snackbar-region]` are scrollers, each
 * with its own room.
 *
 * A focused control of the page is revealed when it was in sight at the last look and, after the bar or the window
 * changed, is under the bar or below the fold. One the cook scrolled away was already out of sight at the last look,
 * so it stays. A first show, and content that changes size, reveal only what the bar itself covers: nobody looked
 * before a first show, and content that pushed a control down put it where the page wants it. Only page content
 * counts: a control in a region or in a `[data-snackbar-page]`, never one in a portalled menu or the page's chrome.
 *
 * It writes `--snackbar-block` on the document element (the padding the bar takes) and `--snackbar-room` on each
 * scroller (the space added at its end), always as `<n>px`. A marked page uses `--snackbar-room` exactly once, above
 * anything the snackbar stands on; a region gets it from the web app's global CSS.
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
     * The bar as it now stands: its region element and its height, 0 when nothing is drawn. Its box is measured, never
     * told, so call this again whenever the bar may have moved.
     */
    readonly update: (region: HTMLElement | null, height: number) => void;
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
    // The page whose content the document's room was measured on.
    let measured: Element | null = null;
    let under: Element | null = null;
    // The control a smooth reveal is still scrolling to: those scroll events are not the cook's.
    let revealing: Element | null = null;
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

    /** Under the bar, or below it, off the screen included. */
    const isOutOfSight = (control: HTMLElement): boolean => {
        const bar = barBox();

        return bar !== null && needsClearance(control.getBoundingClientRect(), { ...bar, bottom: Infinity });
    };

    /** Above the window, or below it at any horizontal position. */
    const isOffScreen = (control: HTMLElement): boolean => {
        const { top, bottom } = control.getBoundingClientRect();

        return bottom <= 0 || top >= document.documentElement.clientHeight;
    };

    /** Records whether the focused control is out of sight now. */
    const look = (): void => {
        const control = focused();
        under =
            control !== null && control !== revealing && (isOutOfSight(control) || isOffScreen(control))
                ? control
                : null;
    };

    const evaluate = (scroller: HTMLElement): void => {
        const bar = barBox();
        const control = focused();
        const isDocument = scroller === document.documentElement;
        const pages = isDocument ? [...document.querySelectorAll(PAGE)] : [scroller];

        if (isDocument) {
            // A new page's content starts from no room, so the old page's padding is never counted as content.
            if (measured !== null && !measured.isConnected) {
                held.set(scroller, 0);
                scroller.style.setProperty('--snackbar-room', '0px');
            }

            measured = pages[0] ?? null;
        }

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
            revealing = control;
            under = null;
            control.scrollIntoView({ block: 'nearest', behavior: scrollBehaviorOf() });
        }
    };

    /** Reveals a control that was in sight at the last look; with `onlyUnder`, only one the bar itself covers. */
    const revealIfNewlyCovered = (onlyUnder = false): void => {
        const control = focused();

        if (control !== null && control !== under && (onlyUnder ? isUnder(control) : isOutOfSight(control))) {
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
        }

        look();
        listen();
    };

    const onResize = (): void => {
        evaluateAll();
        revealIfNewlyCovered();
        listen();
    };

    const onContent = (): void => {
        evaluateAll();
        revealIfNewlyCovered(true);
        listen();
    };

    // Content that arrives, leaves or changes size says so itself: the page's own box may not change at all.
    const content = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onContent);
    const watched = new Set<Element>();

    // shortcut: a sibling added beside unchanged children is seen at the next event; add a childList observer if a page
    // adds top-level content that way.
    const watch = (on: boolean): void => {
        const children = on
            ? [...document.querySelectorAll(`${PAGE}, ${REGION}`)].flatMap((element) => [...element.children])
            : [];
        const wanted = new Set(children);

        // Only the changes: `observe` always reports once, so observing everything again would never stop.
        watched.forEach((element) => {
            if (!wanted.has(element)) {
                watched.delete(element);
                content?.unobserve(element);
            }
        });
        wanted.forEach((element) => {
            if (!watched.has(element)) {
                watched.add(element);
                content?.observe(element);
            }
        });
    };

    // The cook moving the page, not a reveal's own smooth scroll.
    const onCookAct = (): void => {
        revealing = null;
    };

    // A press moves focus to what is pressed, and scrolling it then would move it from under the pointer.
    const onPointerDown = (event: Event): void => {
        revealing = null;
        pressed = event.target instanceof Node ? event.target : null;
    };

    const onPressEnd = (): void => {
        revealing = null;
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

    let listening = false;
    let listeningForFocus = false;

    /** Listens for what can change an answer, and only while there is one to change. */
    function listen(): void {
        const showing = height > 0;
        const holding = showing || [...held.values()].some((room) => room > 0);

        // Only the changes: other code on the document must not see this add and remove listeners at every look.
        if (holding !== listening) {
            listening = holding;
            toggle(holding, 'scroll', onScroll);

            if (holding) {
                window.addEventListener('resize', onResize);
            } else {
                window.removeEventListener('resize', onResize);
            }
        }

        if (showing !== listeningForFocus) {
            listeningForFocus = showing;
            toggle(showing, 'focusin', onFocusIn);
            toggle(showing, 'pointerdown', onPointerDown);
            toggle(showing, 'pointercancel', onPressEnd);
            toggle(showing, 'keydown', onPressEnd);
            toggle(showing, 'wheel', onCookAct);
            toggle(showing, 'touchstart', onCookAct);

            if (showing) {
                window.addEventListener('blur', onWindowBlur);
            } else {
                window.removeEventListener('blur', onWindowBlur);
            }
        }

        watch(holding);
    }

    return {
        update: (nextRegion, nextHeight) => {
            const firstShow = height <= 0;
            region = nextRegion;
            height = nextHeight;

            // A look made before this bar came may be stale: without a bar, focus moves are not followed.
            if (firstShow) {
                under = null;
            }

            if (height <= 0) {
                away = null;
                pressed = null;
                revealing = null;
            }

            document.documentElement.style.setProperty('--snackbar-block', `${String(blockOf(height))}px`);
            evaluateAll();
            revealIfNewlyCovered(firstShow);
            listen();
        },
        dispose: () => {
            height = 0;
            under = null;
            revealing = null;
            measured = null;
            const scrollers = [...held.keys()];
            held.clear();
            listen();
            scrollers.forEach((scroller) => scroller.style.removeProperty('--snackbar-room'));
            document.documentElement.style.removeProperty('--snackbar-block');
        },
    };
}
