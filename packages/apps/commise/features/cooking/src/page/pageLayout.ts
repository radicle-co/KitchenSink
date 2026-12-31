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

/** The widths, in px, that a phone's words are fitted to. */
export interface TextWidths {
    readonly now: number;
    readonly coming: number;
}

/** A block's pads from the edges of its own column, in px. */
export interface Pads {
    readonly start: number;
    readonly end: number;
}

/** What the parts of the page pad by, in px (mockups r7-page-final). */
export interface PageEdges {
    readonly now: Pads;
    readonly coming: Pads;
    /** The width of a tablet's centred column; no other room has one. */
    readonly column?: number;
    /** How far a tick row starts before the words of a one-line step, so its words start where theirs do. */
    readonly pull: number;
}

const PADS = {
    phone: { number: 48, plain: 16, end: 16 },
    tablet: { start: 40, end: 0 },
    desktop: { start: 80, end: 32 },
    now: { start: 56, end: 24 },
    coming: { start: 24, end: 24 },
} as const;

const PULL = { phone: 32, tablet: 40, desktop: 48 } as const;

/** The desktop's recipe column, and the share of a sideways page that the coming steps take. */
const DESKTOP_COLUMN = 704;
const COMING_SHARE = 0.38;

/**
 * The same rules for the web, as media queries: the server knows no window. A `rem` in a media query is the browser's
 * default text size, so it grows with the cook's setting. Tailwind builds only class text it can find, so each class is
 * written whole.
 */
export const PAGE_CLASS = {
    /** Hides the step number. */
    noNumber:
        '[@media(max-width:15rem)]:hidden [@media(min-width:640px)_and_(max-height:416px)_and_(max-width:39.99rem)]:hidden',
    /** The current step's own pads. */
    now: 'pe-4 ps-12 [@media(max-width:15rem)]:ps-4 [@media(min-width:640px)_and_(min-height:416.02px)]:pe-0 [@media(min-width:640px)_and_(min-height:416.02px)]:ps-10 [@media(min-width:640px)_and_(min-width:40rem)_and_(max-height:416px)]:pe-6 [@media(min-width:640px)_and_(min-width:40rem)_and_(max-height:416px)]:ps-14 min-[1024px]:min-[62rem]:pe-8! min-[1024px]:min-[62rem]:ps-20! [@media(min-width:640px)_and_(min-height:416.02px)]:mx-auto [@media(min-width:640px)_and_(min-height:416.02px)]:w-[min(640px,100%-48px)] min-[1024px]:min-[62rem]:mx-0! min-[1024px]:min-[62rem]:w-auto! [@media(min-width:640px)_and_(max-height:416px)_and_(max-width:39.99rem)]:ps-4',
    /** The coming steps' pads. */
    coming: 'pe-4 ps-12 [@media(max-width:15rem)]:ps-4 [@media(min-width:640px)_and_(min-height:416.02px)]:pe-0 [@media(min-width:640px)_and_(min-height:416.02px)]:ps-10 [@media(min-width:640px)_and_(min-width:40rem)_and_(max-height:416px)]:px-6 min-[1024px]:min-[62rem]:pe-8! min-[1024px]:min-[62rem]:ps-20! [@media(min-width:640px)_and_(min-height:416.02px)]:mx-auto [@media(min-width:640px)_and_(min-height:416.02px)]:w-[min(640px,100%-48px)] min-[1024px]:min-[62rem]:mx-0! min-[1024px]:min-[62rem]:w-auto! [@media(min-width:640px)_and_(max-height:416px)_and_(max-width:39.99rem)]:ps-4',
    /** Where the step's number stands. */
    number: 'start-4 [@media(min-width:640px)_and_(min-height:416.02px)]:start-0 [@media(min-width:640px)_and_(min-width:40rem)_and_(max-height:416px)]:start-6 min-[1024px]:min-[62rem]:start-8!',
    /** A tick row: it starts in the number's margin, and its gap takes what the box leaves. */
    tickRow:
        '-ms-8 gap-2 [@media(max-width:15rem)]:ms-0 [@media(min-width:640px)_and_(min-height:416.02px)]:-ms-10 [@media(min-width:640px)_and_(min-height:416.02px)]:gap-4 min-[1024px]:min-[62rem]:-ms-12! min-[1024px]:min-[62rem]:gap-6! [@media(min-width:640px)_and_(max-height:416px)_and_(max-width:39.99rem)]:ms-0',
    /** Hidden where the ingredients column stands. */
    phoneOnlyAside: 'min-[1024px]:min-[62rem]:hidden',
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
 * The pads for a room. A phone's count from the edge of the page, a tablet's from the edge of its column.
 *
 * @param room - The window less its safe areas, and the cook's text size.
 * @returns What each block pads by. Pure.
 */
export function pageEdges(room: CookingRoom): PageEdges {
    const { showsStepNumber, comingBeside, comingFlowsOn, hasAside } = pageLayout(room);
    const { phone, tablet, desktop } = PADS;

    if (comingBeside) {
        return { now: PADS.now, coming: PADS.coming, pull: PULL.phone };
    }

    const numbered = { start: showsStepNumber ? phone.number : phone.plain, end: phone.end };
    const pads = hasAside ? desktop : comingFlowsOn ? tablet : numbered;
    const pull = hasAside ? PULL.desktop : comingFlowsOn ? PULL.tablet : PULL.phone;

    const column = comingFlowsOn && !hasAside ? Math.min(COLUMN.max, room.width - EDGES.tablet) : undefined;

    return { now: pads, coming: pads, column, pull: showsStepNumber ? pull : 0 };
}

/**
 * The widths for a room.
 *
 * @param room - The window less its safe areas, and the cook's text size.
 * @returns What each block of words has. Pure.
 */
export function textWidths(room: CookingRoom): TextWidths {
    const { comingBeside, comingFlowsOn, hasAside } = pageLayout(room);
    const { now, coming } = pageEdges(room);
    const inside = (column: number, pads: Pads): number => column - pads.start - pads.end;

    if (comingBeside) {
        return {
            now: inside(Math.floor(room.width * (1 - COMING_SHARE)), now),
            coming: inside(Math.floor(room.width * COMING_SHARE), coming),
        };
    }

    const column = hasAside
        ? DESKTOP_COLUMN
        : comingFlowsOn
          ? Math.min(COLUMN.max, room.width - EDGES.tablet)
          : room.width;

    return { now: inside(column, now), coming: inside(column, coming) };
}
