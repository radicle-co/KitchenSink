/**
 * @module @commise/ui/scroll-host — the shared contract of the design-system `ScrollHost`
 * (`docs/architecture/uiOverhaulBlueprint.md` A7): ONE host per screen over the screen's ONE vertical scroller. It
 * reports what the chrome reacts to — whether the large title has scrolled under the top row (`condensed`), the scroll
 * direction and the top (the floating button), the current section (slices 6-7) — and moves the scroller (`scrollToTop`,
 * `scrollToSection`). Consumers only read; nothing else holds the scroller.
 *
 * - **Native:** the screen's scroller takes `bind` (a render prop), so `ScrollView`, `FlatList` and `FlashList` all
 *   work the same; the heading and each section report their layout through `headingLayout`/`sectionLayout`, so they
 *   must be DIRECT children of the content container (`onLayout` `y` is relative to the parent). `handle` is the same
 *   scroller, for React Navigation's `useScrollToTop`, so the one scroller has one ref.
 * - **Web:** the document scrolls. The heading and sections are found by their element ids, which the accessibility
 *   contract already requires, so the web leaf holds no ref; `bind`, `headingLayout`, `sectionLayout` and `handle` are
 *   inert there.
 */
import type { ReactNode, RefObject } from 'react';
import type { Animated } from 'react-native';

import type { CurrentChangeListener } from './currentChange.js';

/** A scroller this host can move: a `ScrollView`, or a `FlatList`/`FlashList`. */
export type ScrollTarget =
    | { scrollTo(options: { x?: number; y?: number; animated?: boolean }): void }
    | { scrollToOffset(options: { offset: number; animated?: boolean }): void };

/** The layout event a heading or section reports (React Native's `onLayout`, structurally). */
export interface LayoutReport {
    readonly nativeEvent: { readonly layout: { readonly y: number; readonly height: number } };
}

/** The scroll event the native scroller reports (React Native's `onScroll`, structurally). */
export interface ScrollReport {
    readonly nativeEvent: {
        readonly contentOffset: { readonly y: number };
        readonly layoutMeasurement: { readonly height: number };
        readonly contentSize: { readonly height: number };
    };
}

/** What the screen's one scroller spreads onto itself (native). */
export interface ScrollBind {
    readonly ref: (node: ScrollTarget | null) => void;
    readonly onScroll: (event: ScrollReport) => void;
    /** The cook began a drag: it releases a section a jump is holding (a programmatic scroll never drags). */
    readonly onScrollBeginDrag: () => void;
    /** The iPhone's status-bar tap, which scrolls the page as the cook's own drag does. Native only. */
    readonly onScrollToTop?: () => void;
    /** The cook's drag ended: a drag with no momentum reports nothing else. */
    readonly onScrollEndDrag: () => void;
    /** A momentum began: after a drag, the page coasts. Native only. */
    readonly onMomentumScrollBegin?: () => void;
    /**
     * A scroll's momentum ended. It never releases a held section by itself (Android reports one for the jump's own
     * `scrollTo`); it arms the release, which the next scroll performs.
     */
    readonly onMomentumScrollEnd: () => void;
    readonly scrollEventThrottle: 16;
    /** The scroller's visible area. ⚠️ A scroller that needs its own `onLayout` composes it with this one. */
    readonly onLayout: (event: LayoutReport) => void;
    /** The content's size, the end included. */
    readonly onContentSizeChange: (width: number, height: number) => void;
}

/** What a screen's chrome reads from its host. */
export interface ScrollHostApi {
    /** Whether the large title's heading has scrolled under the top row: the condensed bar shows. */
    readonly condensed: boolean;
    /** Whether the last scroll moved down the page. */
    readonly scrollingDown: boolean;
    /** Whether the scroller is at its top. */
    readonly atTop: boolean;
    /** The section the reader is in, if the screen has sections. */
    readonly current: string | undefined;
    /**
     * Subscribes to the scroll spy's section changes, raised from the scroll handler. For a consumer that ACTS on a
     * change; one that draws the section reads {@link current}. The function is stable for the host's life.
     *
     * @returns The unsubscribe.
     */
    readonly onCurrentChange: (listener: CurrentChangeListener) => () => void;
    /** How many viewports down the reader is, to the quarter: "Back to top" waits for four. */
    readonly viewportsDown: number;
    /** How many viewports tall the page is, to the quarter. */
    readonly pageViewports: number;
    /** Scroll to the top: instant under reduced motion. */
    readonly scrollToTop: () => void;
    /**
     * Jump to a section: instant under reduced motion. The ONE section jump; `SectionSwitch` calls it. Web scrolls the
     * section to its own scroll margin. Native puts the section's top 16 dp under the scroller's top, or on the
     * activation line when that sits higher. Web also moves focus to the element (it carries `tabIndex={-1}`) and
     * records the hash in place. The section is then {@link current} until the cook scrolls again, even when the page is
     * too short for it to reach the line.
     */
    readonly scrollToSection: (id: string) => void;
    /**
     * Scroll a field to the middle of the viewport (the sticky chrome sits at both edges) and focus it: where a refused
     * Publish takes the cook (build spec §7.8), and a refused Done in the row editor. Unlike a section it is not
     * addressable, so no hash is recorded.
     *
     * @returns Whether a field with that id was found. Web looks the element up. Native holds no field registry: it
     *     names the field to every field (`FieldTargetContext`), which the one with that id answers by asking the field
     *     reveal host to centre it and moving the screen-reader cursor to itself (a field under a bottom sheet also
     *     puts the keyboard away first). It cannot know whether a field with that id is mounted, so it always answers
     *     `true`, and the caller does not fall back to the section's heading. A named field's scroll replaces the
     *     section jump's, and releases its hold.
     */
    readonly scrollToField: (id: string) => boolean;
    /**
     * Scroll so two elements show together, with the smallest scroll: a new row and the field under it
     * (`docs/design/uiOverhaul/ingredientArrival.md`). The span runs from the top of `topId` to the bottom of `bottomId`,
     * inside what the document's `scroll-padding` leaves of the window, with a gap at each edge; when it is taller than
     * that, the bottom element wins (SC 2.4.11). Instant under reduced motion. It never moves focus: the cook is typing
     * in the bottom element.
     *
     * @returns Whether both elements were found. Native finds no element by id (its fields ask the field reveal host
     *     through `FieldRevealContext` instead), so it always answers `false`.
     */
    readonly revealSpan: (topId: string, bottomId: string) => boolean;
    /**
     * Show an element from its top, under the sticky chrome: a deep link to an ingredient row, whose box ends in its open
     * editor's Done and Cancel. ONE scroll from both of its edges, inside what the document's `scroll-padding` leaves of
     * the window: its top one gap below the top edge, unless it does not fit between the edges, when its end wins (its
     * bottom one gap above the bottom edge, as in `revealSpan`) and as much of it as fits shows above. Instant under
     * reduced motion. It moves no focus, records no hash and holds no section: the element is not a section.
     *
     * @returns Whether the element was found. Native finds no element by id: the element hears it was named
     *     (`useFieldStartReveal`) and asks the field reveal host, so it always answers `true`.
     */
    readonly scrollToStart: (id: string) => boolean;
    /**
     * Show an element only when it is hidden, by the smallest scroll that shows it, and not at all when it already
     * shows. It moves no focus and no screen-reader cursor.
     *
     * @returns Whether the element was found. Native finds no element by id: the element hears it was named
     *     (`useFieldStartReveal`) and asks the field reveal host, so it always answers `true`.
     */
    readonly showIfHidden: (id: string) => boolean;
    /** The heading's layout report (native). Inert on web, which finds the heading by `headingId`. */
    readonly headingLayout: (event: LayoutReport) => void;
    /** A section's layout report (native). Inert on web, which finds sections by id. */
    readonly sectionLayout: (id: string) => (event: LayoutReport) => void;
    /**
     * The scroller, for React Navigation's `useScrollToTop` (native). Always empty on web.
     *
     * ⚠️ A snapshot, not a live ref: the host builds a new one when the scroller mounts, and the first render's is
     * empty. Read it from the render that uses it; a handle kept from an earlier render stays empty.
     */
    readonly handle: RefObject<ScrollTarget | null>;
    /**
     * The scroller's vertical offset as one stable `Animated.Value` (native). The host only OWNS it: a list that attaches a
     * native `Animated.event` writes the offset into it, and a chrome `interpolate`s from it with no JS hop per frame.
     * ⛔ `bind.onScroll` stays a plain function for every scroller. Absent on web, where the document scrolls.
     */
    readonly scrollY?: Animated.Value;
}

/** The cross-platform `ScrollHost` contract. */
export interface ScrollHostProps {
    /** The page's H1 id. Web watches it to decide `condensed`; native reads `headingLayout` instead. */
    readonly headingId?: string;
    /** The section ids, in page order, for `current` and `scrollToSection`. */
    readonly sections?: readonly string[];
    /**
     * How far below the scroller's top the activation line sits, px: under a sticky bar, say. Defaults to 0. A native
     * jump never lands a section under this line, and the spy names the section it landed on when the next one starts
     * more than the line minus the 16 dp landing gap lower and the page is not at its end.
     */
    readonly activationOffset?: number;
    /** The screen. On native, a function of the scroller's `bind`; on web the document scrolls and `bind` is unused. */
    readonly children: ReactNode | ((bind: ScrollBind) => ReactNode);
}

/**
 * The web `ScrollHost`'s props: the shared contract plus the one input only the DOM has. Native does not take it: its
 * title block reports its layout relative to the header, and the content's top padding (the bar's height) cancels the bar's
 * cover, so `y >= layout.y + layout.height` already is the line under the bar.
 */
export interface ScrollHostWebProps extends ScrollHostProps {
    /**
     * How tall a bar pinned over the top of the viewport is, px, AS RENDERED (a bar of `3.5rem + env(safe-area-inset-top)`
     * is taller on a notched phone than on a desktop). The `condensed` watch measures the heading from under the bar (a
     * `-topInset` top margin on the observer), because the bar, not the viewport's top, is where a heading is gone.
     * Defaults to 0.
     */
    readonly topInset?: number;
}

/** The scroll state the host derives from one position. */
export interface ScrollState {
    readonly condensed: boolean;
    readonly scrollingDown: boolean;
    readonly atTop: boolean;
    readonly current: string | undefined;
    readonly viewportsDown: number;
    readonly pageViewports: number;
}

/** A position, the one before it, and the page's geometry. */
export interface ScrollSample {
    readonly y: number;
    readonly previousY: number;
    /** The y at which the heading has fully scrolled away, or undefined before it reports. */
    readonly headingBottom: number | undefined;
    readonly atEnd: boolean;
    /** The scroller's visible height. */
    readonly viewportHeight: number;
    /** The scroller's content height. */
    readonly contentHeight: number;
}

/**
 * The movement under which a position change does not flip the direction: a rubber-band bounce or a sub-pixel jitter
 * must not make the floating button flicker.
 */
export const DIRECTION_DEAD_ZONE_PX = 4;

/**
 * The step depth is reported in, in viewports. Coarse on purpose: a finer depth would re-render the screen on every
 * frame of a scroll, and nothing reads depth more finely than "four screens down".
 */
export const DEPTH_STEP_VIEWPORTS = 0.25;
