'use client';

/**
 * @module @commise/ui/scroll-host — the web design-system {@link ScrollHost} (`docs/architecture/uiOverhaulBlueprint.md`
 * A7). The document scrolls, so the host holds NO ref: it finds the heading and the sections by their element ids,
 * which the accessibility contract already requires.
 *
 * - `condensed` comes from an `IntersectionObserver` on the heading: no scroll listener for it. A page that pins a bar
 *   over the top passes its height as `topInset`, and the observer then measures from under the bar.
 * - The direction and the top come from ONE passive `scroll` listener on `window`, throttled to a frame. It is the one
 *   web scroll listener PER HOST, and it exists because an `IntersectionObserver` cannot tell direction; the floating
 *   button and "Back to top" both read it from here. A pushed page's `PushedPageFrame` mounts a second, nested host (the
 *   shell's has no `headingId`, so it never reports `condensed`), so such a page has two, each read by its own chrome.
 * - `revealSpan` shows a new row and the field under it together (`ingredientArrival.md`): it reads both positions, keeps
 *   clear of the document's `scroll-padding`, and takes the pure `spanTarget`'s offset. It never calls `focus()`.
 * - Jumps call `scrollIntoView` and `history.replaceState`, instant under `prefers-reduced-motion`.
 * - A jump HOLDS `current` on the section it named until the cook scrolls again, even when the page is too short for
 *   that section to reach the activation line. The jump's own scroll never releases it; the cook's own input does (a
 *   wheel, a touch, a scroll key outside a field, `scrollToTop`), and so does any scroll once the jump's scroll has
 *   ended (`scrollend`, or {@link JUMP_SETTLE_MS} for a jump that did not move), which is how a scrollbar drag reads.
 * - A change of the scroll spy's section is raised from the same scroll listener (`onCurrentChange`), so a consumer
 *   that acts on it subscribes rather than watching `current` through an effect.
 *
 * ORCHESTRATION of the screen's scroll: it holds the state its chrome reads and moves the scroller.
 *
 * @pattern Mediator over the document's scroll — the chrome reads, nothing else listens
 * @pattern Observer — the heading watch and the scroll spy, through the one `currentSectionOf` algorithm
 */
import { useEffect, useMemo, useState, type FC } from 'react';

import type { ScrollBind, ScrollHostApi, ScrollHostWebProps, ScrollTarget } from './props.js';
import { createCurrentChangeSubject } from './currentChange.js';
import { currentSectionOf } from './currentSection.js';
import { ScrollHostContext } from './scrollHostContext.js';
import { INITIAL_SCROLL_STATE, nextScrollState } from './scrollState.js';
import { REVEAL_GAP_DP } from '../fieldReveal/fieldReveal.js';
import { spanTarget, startSpanTarget } from '../fieldReveal/spanReveal.js';

/** How close to the end counts as the end, px. */
const END_SLOP_PX = 1;

/** How long a jump's own scroll is given to end when the browser reports no `scrollend` (a jump that did not move). */
const JUMP_SETTLE_MS = 1_000;

/** The keys that scroll the document when focus is not in a field. */
const SCROLL_KEYS: ReadonlySet<string> = new Set(['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', ' ']);

/** Whether a key event belongs to a field the cook is typing in, so it scrolls nothing. */
function isTyping(target: EventTarget | null): boolean {
    return (
        target instanceof HTMLElement &&
        (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
    );
}

/** A handle that is always empty: the document is not a React Native scroller. */
const NO_HANDLE: { readonly current: ScrollTarget | null } = { current: null };

/** The bind a shared screen's render prop receives on web, where the document scrolls and nothing binds. */
const INERT_BIND: ScrollBind = {
    ref: () => undefined,
    onScroll: () => undefined,
    onScrollBeginDrag: () => undefined,
    onMomentumScrollEnd: () => undefined,
    scrollEventThrottle: 16,
};

/** The behaviour a jump takes: smooth, or instant under reduced motion. Reads the media query. */
function jumpBehavior(): ScrollBehavior {
    // A browser without `matchMedia` reports no preference, so the jump keeps the default motion.
    const reduce =
        typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    return reduce ? 'auto' : 'smooth';
}

/** A computed length in px, or 0 for `auto`, an empty value or a length jsdom does not compute. */
const pxOf = (length: string): number => {
    const px = Number.parseFloat(length);

    return Number.isFinite(px) ? px : 0;
};

/**
 * The window less what the document keeps clear at its edges (the sticky header, the action bar): the same
 * `scroll-padding` a focused control's own scroll honours, so every reveal here and the browser cannot disagree.
 *
 * @returns The top clearance and the height of the free area, in px. @sideEffect Reads computed style and the window.
 */
function freeArea(): { readonly clearTop: number; readonly viewport: number } {
    const padding = window.getComputedStyle(document.documentElement);
    const clearTop = pxOf(padding.scrollPaddingTop);

    return { clearTop, viewport: window.innerHeight - clearTop - pxOf(padding.scrollPaddingBottom) };
}

/**
 * The web design-system scroll host.
 *
 * @componentKind orchestration
 */
export const ScrollHost: FC<ScrollHostWebProps> = ({
    headingId,
    sections,
    activationOffset = 0,
    topInset = 0,
    children,
}) => {
    const [state, setState] = useState(INITIAL_SCROLL_STATE);
    const [changes] = useState(createCurrentChangeSubject);
    const [headingGone, setHeadingGone] = useState(false);
    // The section a jump named, held as current until the cook scrolls again.
    const [held, setHeld] = useState<string | undefined>(undefined);
    const holding = held !== undefined;
    const sectionKey = sections?.join('\n') ?? '';

    // @sideEffect Watches the heading leave the top of the viewport.
    useEffect(() => {
        const heading = headingId === undefined ? null : document.getElementById(headingId);

        if (heading === null || typeof IntersectionObserver !== 'function') {
            return undefined;
        }

        // A bar pinned over the top covers `topInset` px of the viewport: the heading is gone when it is under the bar.
        const observer = new IntersectionObserver(
            ([entry]) => {
                if (entry !== undefined) {
                    setHeadingGone(!entry.isIntersecting && entry.boundingClientRect.top < topInset);
                }
            },
            { rootMargin: `${-topInset}px 0px 0px 0px` },
        );
        observer.observe(heading);

        return () => observer.disconnect();
    }, [headingId, topInset]);

    // @sideEffect Subscribes to the document's scroll, passive and once per frame.
    useEffect(() => {
        const ids = sectionKey === '' ? [] : sectionKey.split('\n');
        let previousY = window.scrollY;
        // The spy's section at the last sample. A fresh subscription starts with none, so its first change reports
        // `previous: undefined`, the "first report" a consumer already discounts.
        let previousSection: string | undefined;
        let frame: number | undefined;

        const sample = (): void => {
            frame = undefined;
            const y = window.scrollY;
            const root = document.documentElement;
            const atEnd = y + window.innerHeight >= root.scrollHeight - END_SLOP_PX;
            const tops = ids.flatMap((id) => {
                const node = document.getElementById(id);

                return node === null ? [] : [{ id, top: node.getBoundingClientRect().top + y }];
            });

            // ⛔ Captured as a const BEFORE `previousY` advances: the updater may run later, during render, and would
            // otherwise read the advanced value and see no movement at all.
            const sampleOf = {
                y,
                previousY,
                headingBottom: undefined,
                atEnd,
                viewportHeight: window.innerHeight,
                contentHeight: root.scrollHeight,
            };
            previousY = y;
            setState((previous) => nextScrollState(previous, sampleOf, tops, activationOffset));

            const section = currentSectionOf(tops, y, activationOffset, atEnd);

            if (section !== previousSection) {
                changes.notify(section, previousSection);
                previousSection = section;
            }
        };

        const onScroll = (): void => {
            if (frame === undefined) {
                frame = window.requestAnimationFrame(sample);
            }
        };

        window.addEventListener('scroll', onScroll, { passive: true });

        return () => {
            window.removeEventListener('scroll', onScroll);

            if (frame !== undefined) {
                window.cancelAnimationFrame(frame);
            }
        };
    }, [activationOffset, changes, sectionKey]);

    // @sideEffect While a jump holds, listens for the cook's own scroll, which releases it.
    useEffect(() => {
        if (!holding) {
            return undefined;
        }

        let settled = false;
        const release = (): void => setHeld(undefined);

        const settle = (): void => {
            settled = true;
        };

        const onScroll = (): void => {
            if (settled) {
                release();
            }
        };

        const onKey = (event: KeyboardEvent): void => {
            if (SCROLL_KEYS.has(event.key) && !isTyping(event.target)) {
                release();
            }
        };

        const timer = window.setTimeout(settle, JUMP_SETTLE_MS);

        window.addEventListener('wheel', release, { passive: true });
        window.addEventListener('touchstart', release, { passive: true });
        window.addEventListener('keydown', onKey);
        window.addEventListener('scrollend', settle);
        window.addEventListener('scroll', onScroll, { passive: true });

        return () => {
            window.clearTimeout(timer);
            window.removeEventListener('wheel', release);
            window.removeEventListener('touchstart', release);
            window.removeEventListener('keydown', onKey);
            window.removeEventListener('scrollend', settle);
            window.removeEventListener('scroll', onScroll);
        };
    }, [holding]);

    const api = useMemo<ScrollHostApi>(
        () => ({
            ...state,
            current: held ?? state.current,
            condensed: headingGone,
            onCurrentChange: changes.subscribe,
            scrollToTop: () => {
                setHeld(undefined);
                window.scrollTo({ top: 0, behavior: jumpBehavior() });
            },
            scrollToSection: (id) => {
                const target = document.getElementById(id);

                if (target === null) {
                    return;
                }

                // `scrollIntoView` keeps it clear of the sticky chrome: it adds the heading's own `scroll-margin-top`
                // to the document's `scroll-padding-top`, where a screen sets one. Focus follows the jump (it carries
                // `tabIndex={-1}`), without a second scroll.
                target.scrollIntoView({ behavior: jumpBehavior(), block: 'start' });
                target.focus({ preventScroll: true });
                // `null` state: Next's own shallow-update path, so its router learns the hash (`__NA` would skip that).
                window.history.replaceState(null, '', `#${id}`);
                setHeld(id);
            },
            scrollToField: (id) => {
                const target = document.getElementById(id);

                if (target === null) {
                    return false;
                }

                // Centred: the sticky header and the action bar sit at the viewport's edges. Focus follows without a
                // second scroll (SC 2.4.3), and no hash is recorded: a field is not an address.
                target.scrollIntoView({ behavior: jumpBehavior(), block: 'center' });
                target.focus({ preventScroll: true });

                return true;
            },
            scrollToStart: (id) => {
                const target = document.getElementById(id);

                if (target === null) {
                    return false;
                }

                // ONE scroll from both of the element's edges: its top one gap under the header, or, when it and its end
                // (the row editor's Done and Cancel) do not fit between the header and the bar, its end one gap above
                // the bar (`startSpanTarget`). Two scrolls would race: the first is smooth and still moving when the
                // second reads positions.
                const { clearTop, viewport } = freeArea();
                const box = target.getBoundingClientRect();
                const place = startSpanTarget({
                    top: box.top - clearTop,
                    bottom: box.bottom - clearTop,
                    offset: window.scrollY,
                    viewport,
                    keep: REVEAL_GAP_DP,
                });

                if (place !== null) {
                    window.scrollTo({ top: place, behavior: jumpBehavior() });
                }

                return true;
            },
            showIfHidden: (id) => {
                const target = document.getElementById(id);

                if (target === null) {
                    return false;
                }

                // The browser's own smallest scroll, inside the document's `scroll-padding`: nothing moves for an
                // element that shows.
                target.scrollIntoView({ behavior: jumpBehavior(), block: 'nearest' });

                return true;
            },
            revealSpan: (topId, bottomId) => {
                const top = document.getElementById(topId);
                const bottom = document.getElementById(bottomId);

                if (top === null || bottom === null) {
                    return false;
                }

                const { clearTop, viewport } = freeArea();
                const target = spanTarget({
                    top: top.getBoundingClientRect().top - clearTop,
                    bottom: bottom.getBoundingClientRect().bottom - clearTop,
                    offset: window.scrollY,
                    viewport,
                    keep: REVEAL_GAP_DP,
                });

                if (target !== null) {
                    window.scrollTo({ top: target, behavior: jumpBehavior() });
                }

                return true;
            },
            headingLayout: () => undefined,
            sectionLayout: () => () => undefined,
            handle: NO_HANDLE,
        }),
        [changes, headingGone, held, state],
    );

    return (
        <ScrollHostContext.Provider value={api}>
            {typeof children === 'function' ? children(INERT_BIND) : children}
        </ScrollHostContext.Provider>
    );
};
