/**
 * @module page/pageLayout — how the cooking page is arranged in a room (spec sections 2 and 17, D183). The phone reads
 * these facts from its window. The web server knows no window, so there CSS arranges the page with the same numbers.
 *
 * @pattern Policy — one pure rule for both platforms
 */
import type { CookingRoom } from '../room/cookingRoom.js';

/** The page is sideways at this width or wider and this height or lower, in px at every text size. */
export const SIDEWAYS_QUERY = { minWidth: 640, maxHeight: 416 } as const;

/** The ingredients column needs both widths: in px, and in em of the cook's text (16 px at the default). */
export const ASIDE_QUERY = { minWidth: 1024, minEm: 62 } as const;

/** Sideways, the coming steps stand beside the step, and the step number shows, from this many em of the text. */
export const BESIDE_MIN_EM = 40;

/** A page no wider than this many em of the text has no room for the step number. */
const NUMBER_MIN_EM = 15;

/** The tablet's and desktop's column, and the least width that flows the later steps on. */
const COLUMN = { max: 640, from: 640 } as const;

/** What stands beside a sideways section: both edges, the gap, and Back and Next step. */
const SIDEWAYS_REST = 48 + 32 + 340;

/** A phone's two side edges, and a tablet's at their narrowest. */
const EDGES = { phone: 2 * 16, tablet: 2 * 24 } as const;

const EM = 16;

/** The step's own pads in px: the number's margin, or the plain side, and the end. */
const PADS = { numbered: 48, plain: 16, end: 16 } as const;

/** The step before stands in both edges' pads, after its tick and the gap. */
const PREVIOUS_REST = 2 * 32 + 16 + 16;

/** The widths, in px, that a phone's words are fitted to. */
export interface TextWidths {
    readonly now: number;
    readonly coming: number;
    readonly previous: number;
}

/**
 * The same rules for the web, as media queries: the server knows no window. A `rem` in a media query is the browser's
 * default text size, so it grows with the cook's setting. Tailwind builds only class text it can find, so each class is
 * written whole.
 */
export const PAGE_CLASS = {
    /** Hides the step number. */
    noNumber: 'max-[15rem]:hidden [@media(min-width:640px)_and_(max-height:416px)_and_(max-width:39.99rem)]:hidden',
    /** The block of later steps: hidden until the coming steps flow on. */
    flows: 'hidden [@media(min-width:640px)_and_(min-height:416.02px)]:block min-[1024px]:min-[62rem]:block',
    /** The phone's second coming step: hidden where they flow on. */
    phoneOnly: '[@media(min-width:640px)_and_(min-height:416.02px)]:hidden min-[1024px]:min-[62rem]:hidden',
} as const;

/** The arrangement of the cooking page. */
export interface PageLayout {
    /** The width of the timer section, in px. */
    readonly sectionWidth: number;
    /** The section stands beside Back and Next step. */
    readonly dockIsOneRow: boolean;
    /** The coming steps stand beside the step. */
    readonly comingBeside: boolean;
    /** The ingredients column stands on the right. */
    readonly hasAside: boolean;
    readonly showsStepNumber: boolean;
    /** Every later step is shown, as on a tablet and a desktop. */
    readonly comingFlowsOn: boolean;
}

/**
 * The arrangement for a room.
 *
 * @param room - The window less its safe areas, and the cook's text size.
 * @returns What stands where. Pure.
 */
export function pageLayout({ width, height, scale }: CookingRoom): PageLayout {
    const hasAside = width >= ASIDE_QUERY.minWidth && width >= ASIDE_QUERY.minEm * EM * scale;
    const sideways = !hasAside && width >= SIDEWAYS_QUERY.minWidth && height <= SIDEWAYS_QUERY.maxHeight;
    const wideForText = width >= BESIDE_MIN_EM * EM * scale;
    const comingFlowsOn = !sideways && width >= COLUMN.from;
    const column = Math.min(COLUMN.max, width - (comingFlowsOn ? EDGES.tablet : EDGES.phone));

    return {
        sectionWidth: sideways ? width - SIDEWAYS_REST : column,
        dockIsOneRow: sideways || hasAside,
        comingBeside: sideways && wideForText,
        hasAside,
        showsStepNumber: width > NUMBER_MIN_EM * EM * scale && (!sideways || wideForText),
        comingFlowsOn,
    };
}

/**
 * The widths for a room.
 *
 * @param room - The window less its safe areas, and the cook's text size.
 * @returns What each block of words has. Pure.
 */
export function textWidths(room: CookingRoom): TextWidths {
    const { sectionWidth, showsStepNumber, comingBeside } = pageLayout(room);
    const pads = (showsStepNumber ? PADS.numbered : PADS.plain) + PADS.end;
    const now = sectionWidth - pads;

    return { now, coming: comingBeside ? SIDEWAYS_REST - pads : now, previous: sectionWidth - PREVIOUS_REST };
}
