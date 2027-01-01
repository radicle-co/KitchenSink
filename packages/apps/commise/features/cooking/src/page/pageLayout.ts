/**
 * @module page/pageLayout — how the cooking page is arranged in a room (spec sections 2 and 17, D183). The phone reads
 * these facts from its window. The web server knows no window, so there CSS arranges the page with the same numbers.
 *
 * @pattern Policy — one pure rule for both platforms
 */
import { gapFor } from '@commise/ui/gap';
import { typeRole } from '@commise/ui/typography';

import { hasAsideColumn, isNarrowSideways, isSideways, type CookingRoom } from '../room/cookingRoom.js';
import { isNarrowPage } from '../timerSection/narrowPage.js';
import type { CookingDockProps } from './dockProps.js';

/** The line at the left edge of the coming steps where they stand beside the step. */
const BESIDE_LINE_PX = 1;

/** Sideways, the coming steps stand beside the step, and the step number shows, from this many em of the text. */
const BESIDE_MIN_EM = 40;

/**
 * A page no wider than this many em of the text has no room for the step number. A recipe with ten steps or more needs
 * a wider margin for its two digits, so its number goes earlier (D192).
 */
const NUMBER_MIN_EM = { oneDigit: 15, twoDigits: 20 } as const;

const TWO_DIGITS_FROM = 10;

/** Two of the widest digits at the size of a step, in em of the text, and the gap after them. */
const DIGITS_EM = 2.25;
const DIGITS_GAP = 8;

/** The tablet's and desktop's column. */
export const COLUMN_PX = 640;

/** The least width that flows the later steps on. */
const FLOWS_FROM_PX = 640;

/** The room of Back and Next step where they share a sideways dock row. */
export const SIDEWAYS_DOCK_PX = 340;

/** A sideways dock's side edge. */
const SIDEWAYS_EDGE = 24;

/** What stands beside a sideways section: both edges, the gap, and those two buttons. */
const SIDEWAYS_REST = 2 * SIDEWAYS_EDGE + 32 + SIDEWAYS_DOCK_PX;

/** A phone's two side edges, and a tablet's at their narrowest. */
const EDGES = { phone: 2 * 16, tablet: 2 * 24 } as const;

const EM = 16;

/** The widths, in px, that a phone's words are fitted to. */
export interface TextWidths {
    readonly now: number;
    readonly coming: number;
}

/** A block's pads from the edges of its own column, in px. */
interface Pads {
    readonly start: number;
    readonly end: number;
}

/** What the parts of the page pad by, in px (mockups r7-page-final). */
export interface PageEdges {
    readonly now: Pads;
    readonly coming: Pads;
    /** Where the step's number starts. */
    readonly number: number;
    /** The width of a tablet's centred column; no other room has one. */
    readonly column?: number;
    /** How far a tick row starts before the words of a one-line step, so its box starts where the number does. */
    readonly pull: number;
}

/** Where the number starts and where the words start beside one digit, the block's far pad, and the start without it. */
const PADS = {
    phone: { number: 16, start: 48, end: 16, plain: 16 },
    tablet: { number: 0, start: 40, end: 0, plain: 16 },
    desktop: { number: 32, start: 80, end: 32, plain: 16 },
    sideways: { number: 24, start: 56, end: 24, plain: 24 },
    /** A sideways page too narrow for the coming steps beside: no number, in line with Exit. */
    narrowSideways: { number: 24, start: 24, end: 24, plain: 24 },
    /** The coming steps' own column of a sideways page. */
    beside: { start: 24, end: 24 },
} as const;

/** The desktop's recipe column, pads included, and the share of a sideways page that the coming steps take. */
export const RECIPE_COLUMN_PX = 704;
const COMING_SHARE = 0.38;

/**
 * The same rules for the web, as media queries: the server knows no window. A `rem` in a media query is the browser's
 * default text size, so it grows with the cook's setting. Tailwind builds only class text it can find, so each class is
 * written whole.
 */
export const PAGE_CLASS = {
    /** The side pads of the timer section, which reaches the dock's edge: the dock's sides, and none where it is one row. */
    section:
        'px-[16px] [@media(min-width:640px)_and_(min-height:416.02px)]:px-[max(24px,50%-320px)] [@media(min-width:640px)_and_(max-height:416px)]:px-0 min-[1024px]:min-[62rem]:px-0!',
    /** The side pads of the open section, which owns its whole top and both sides. */
    openSection:
        'ps-[16px] pe-[16px] [@media(min-width:640px)_and_(min-height:416.02px)]:ps-[max(24px,50%-320px)] [@media(min-width:640px)_and_(min-height:416.02px)]:pe-[max(24px,50%-320px)] [@media(min-width:640px)_and_(max-height:416px)]:ps-[24px] [@media(min-width:640px)_and_(max-height:416px)_and_(min-width:52rem)]:pe-0 [@media(min-width:640px)_and_(max-height:416px)_and_(max-width:51.99rem)]:pe-[24px] min-[1024px]:min-[62rem]:ps-[32px]! min-[1024px]:min-[62rem]:pe-0!',
    /** The strip on top of the open section, and where its grab bar starts in it. */
    openStrip:
        'flex shrink-0 flex-col items-center h-[12px] pt-[8px] [@media(min-width:640px)_and_(max-height:416px)_and_(min-width:52rem)]:h-[8px] [@media(min-width:640px)_and_(max-height:416px)_and_(max-width:51.99rem)]:h-[16px] [@media(min-width:640px)_and_(max-height:416px)_and_(max-width:51.99rem)]:pt-[6px] min-[1024px]:min-[62rem]:h-[12px]! min-[1024px]:min-[62rem]:pt-[8px]!',
    /** The pad above the closed bar: none where the dock is one row, which pads itself. */
    barAbove: 'pt-[8px] [@media(min-width:640px)_and_(max-height:416px)]:pt-0 min-[1024px]:min-[62rem]:pt-0!',
    /** The amber under the closed bar, likewise. */
    barUnder: 'pb-[12px] [@media(min-width:640px)_and_(max-height:416px)]:pb-0 min-[1024px]:min-[62rem]:pb-0!',
    /** The grab bar of a one-row dock: out of the flow, 16 above the bar. */
    grip: '[@media(min-width:640px)_and_(max-height:416px)]:absolute [@media(min-width:640px)_and_(max-height:416px)]:inset-x-0 [@media(min-width:640px)_and_(max-height:416px)]:-top-[16px] min-[1024px]:min-[62rem]:absolute min-[1024px]:min-[62rem]:inset-x-0 min-[1024px]:min-[62rem]:-top-[16px]',
    /** Hides the step number. */
    noNumber:
        '[@media(max-width:15rem)]:hidden [@media(min-width:640px)_and_(max-height:416px)_and_(max-width:39.99rem)]:hidden',
    /** The current step's own pads. */
    now: 'pe-[16px] ps-[48px] [@media(max-width:15rem)]:ps-[16px] [@media(min-width:640px)_and_(min-height:416.02px)]:pe-0 [@media(min-width:640px)_and_(min-height:416.02px)]:ps-[40px] [@media(min-width:640px)_and_(min-width:40rem)_and_(max-height:416px)]:pe-[24px] [@media(min-width:640px)_and_(min-width:40rem)_and_(max-height:416px)]:ps-[56px] min-[1024px]:min-[62rem]:pe-[32px]! min-[1024px]:min-[62rem]:ps-[80px]! [@media(min-width:640px)_and_(min-height:416.02px)]:mx-auto [@media(min-width:640px)_and_(min-height:416.02px)]:w-[min(640px,100%-48px)] min-[1024px]:min-[62rem]:mx-0! min-[1024px]:min-[62rem]:w-auto! [@media(min-width:640px)_and_(max-height:416px)_and_(max-width:39.99rem)]:pe-[24px] [@media(min-width:640px)_and_(max-height:416px)_and_(max-width:39.99rem)]:ps-[24px]',
    /** The coming steps' pads. */
    coming: 'pe-[16px] ps-[48px] [@media(max-width:15rem)]:ps-[16px] [@media(min-width:640px)_and_(min-height:416.02px)]:pe-0 [@media(min-width:640px)_and_(min-height:416.02px)]:ps-[40px] [@media(min-width:640px)_and_(min-width:40rem)_and_(max-height:416px)]:px-[24px] min-[1024px]:min-[62rem]:pe-[32px]! min-[1024px]:min-[62rem]:ps-[80px]! [@media(min-width:640px)_and_(min-height:416.02px)]:mx-auto [@media(min-width:640px)_and_(min-height:416.02px)]:w-[min(640px,100%-48px)] min-[1024px]:min-[62rem]:mx-0! min-[1024px]:min-[62rem]:w-auto! [@media(min-width:640px)_and_(max-height:416px)_and_(max-width:39.99rem)]:pe-[24px] [@media(min-width:640px)_and_(max-height:416px)_and_(max-width:39.99rem)]:ps-[24px]',
    /** Where the step's number stands. */
    number: 'start-[16px] [@media(min-width:640px)_and_(min-height:416.02px)]:start-0 [@media(min-width:640px)_and_(min-width:40rem)_and_(max-height:416px)]:start-[24px] min-[1024px]:min-[62rem]:start-[32px]!',
    /** A tick row: it starts in the number's margin, and its gap takes what the box leaves. */
    tickRow:
        '-ms-[32px] gap-[max(8px,32px-1.5rem)] [@media(max-width:15rem)]:ms-0 [@media(min-width:640px)_and_(min-height:416.02px)]:-ms-[40px] [@media(min-width:640px)_and_(min-height:416.02px)]:gap-[max(8px,40px-1.5rem)] min-[1024px]:min-[62rem]:-ms-[48px]! min-[1024px]:min-[62rem]:gap-[max(8px,48px-1.5rem)]! [@media(min-width:640px)_and_(max-height:416px)_and_(max-width:39.99rem)]:ms-0',
    /** The step before, on a desktop: its words start where the step's do. */
    previous: 'pe-[32px] ps-[80px]',
    /** The header: its edges are the step's. On a desktop it stands in the recipe's column. */
    header: 'px-[16px] pt-[16px] [@media(max-width:15rem)]:pt-[8px] [@media(min-width:640px)_and_(min-height:416.02px)]:px-[max(24px,50%-320px)] [@media(min-width:640px)_and_(min-height:416.02px)]:pt-[24px] [@media(min-width:640px)_and_(max-height:416px)]:px-[24px] [@media(min-width:640px)_and_(min-width:40rem)_and_(max-height:416px)]:pt-[12px] min-[1024px]:min-[62rem]:w-full min-[1024px]:min-[62rem]:max-w-[704px] min-[1024px]:min-[62rem]:px-[32px]! min-[1024px]:min-[62rem]:pt-[24px]!',
    /** The dock: its direction and edges. */
    dock: 'flex flex-col gap-[16px] p-[16px] [@media(min-width:640px)_and_(min-height:416.02px)]:px-[max(24px,50%-320px)] [@media(min-width:640px)_and_(max-height:416px)]:flex-row [@media(min-width:640px)_and_(max-height:416px)]:items-center [@media(min-width:640px)_and_(max-height:416px)]:gap-[32px] [@media(min-width:640px)_and_(max-height:416px)]:px-[24px] [@media(min-width:640px)_and_(max-height:416px)]:pt-[24px] [@media(min-width:640px)_and_(max-height:416px)]:pb-[12px] min-[1024px]:min-[62rem]:grid min-[1024px]:min-[62rem]:grid-cols-[640px_1fr] min-[1024px]:min-[62rem]:items-center min-[1024px]:min-[62rem]:gap-x-[64px]! min-[1024px]:min-[62rem]:px-[32px]! min-[1024px]:min-[62rem]:py-[24px]!',
    /** The dock with a timer section: upright it has no pads of its own; one row, it is the dock of `dock`. */
    dockBody:
        'flex min-h-0 flex-col [@media(min-width:640px)_and_(max-height:416px)]:flex-row [@media(min-width:640px)_and_(max-height:416px)]:items-center [@media(min-width:640px)_and_(max-height:416px)]:gap-[32px] [@media(min-width:640px)_and_(max-height:416px)]:px-[24px] [@media(min-width:640px)_and_(max-height:416px)]:pt-[24px] [@media(min-width:640px)_and_(max-height:416px)]:pb-[12px] min-[1024px]:min-[62rem]:grid min-[1024px]:min-[62rem]:grid-cols-[640px_1fr] min-[1024px]:min-[62rem]:items-center min-[1024px]:min-[62rem]:gap-x-[64px]! min-[1024px]:min-[62rem]:px-[32px]! min-[1024px]:min-[62rem]:py-[24px]!',
    /** The place of the buttons in it: the dock's pads upright, and no box where the dock is one row. */
    dockFoot:
        'flex flex-col p-[16px] [@media(min-width:640px)_and_(min-height:416.02px)]:px-[max(24px,50%-320px)] [@media(min-width:640px)_and_(max-height:416px)]:contents min-[1024px]:min-[62rem]:contents!',
    /** The open section beside the buttons. */
    dockOpenRow:
        'flex min-h-0 items-stretch gap-[32px] pe-[24px] min-[1024px]:min-[62rem]:gap-[64px] min-[1024px]:min-[62rem]:pe-[32px]',
    dockOpenFoot: 'flex min-w-0 flex-1 flex-col self-end pb-[12px] min-[1024px]:min-[62rem]:pb-[24px]',
    /**
     * Behind the dock's round corners the calm ground goes on; white beside the recipe column's ground on a
     * desktop, and beside the step sideways (D202, D203).
     */
    behindDock: 'relative bg-paper-calm',
    /** The end page's column: nothing stands beside it, so it takes the whole width. */
    endReading: 'flex min-h-0 flex-1 flex-col',
    /** The end view's edges. The space above a step stands over it already. */
    end: 'px-[16px] pb-[24px] [@media(min-width:640px)_and_(min-height:416.02px)]:px-[max(24px,50%-320px)] [@media(min-width:640px)_and_(max-height:416px)]:px-[24px] min-[1024px]:min-[62rem]:px-[32px]!',
    /** The row of the page: a column, a row sideways and beside the ingredients. */
    body: 'flex min-h-0 flex-1 flex-col [@media(min-width:640px)_and_(min-width:40rem)_and_(max-height:416px)]:flex-row min-[1024px]:min-[62rem]:flex-row',
    /** The step's column: the share a sideways page leaves beside the coming steps, or the desktop's recipe column. */
    reading:
        'flex min-h-0 flex-1 flex-col [@media(min-width:640px)_and_(min-width:40rem)_and_(max-height:416px)]:w-[62%] [@media(min-width:640px)_and_(min-width:40rem)_and_(max-height:416px)]:flex-none min-[1024px]:min-[62rem]:w-[704px]! min-[1024px]:min-[62rem]:flex-none',
    /** The space above the step, which grows with the text. A calm ground after it still reaches the dock. */
    aboveStep: 'flex grow flex-col pt-[calc(4px+1rem)]',
    /** The coming steps beside the step: a sideways page that is wide enough for its text. */
    beside: 'hidden min-h-0 flex-1 flex-col [@media(min-width:640px)_and_(min-width:40rem)_and_(max-height:416px)]:flex min-[1024px]:min-[62rem]:hidden! border-s border-line-rule',
    /** The coming steps under the step: everywhere else. */
    below: 'flex grow flex-col [@media(min-width:640px)_and_(min-width:40rem)_and_(max-height:416px)]:hidden min-[1024px]:min-[62rem]:flex!',
    /** The dock's two buttons: a sideways row keeps their least width, a desktop's second column does not. */
    pair: 'flex min-w-0 flex-auto flex-wrap gap-[12px] [@media(min-width:640px)_and_(max-height:416px)]:min-w-[340px] min-[1024px]:min-[62rem]:col-start-2 min-[1024px]:min-[62rem]:min-w-0!',
    phoneOnlyAside: 'min-[1024px]:min-[62rem]:hidden',
    /** The step before: a desktop alone shows it (R2). */
    desktopOnly: 'hidden min-[1024px]:min-[62rem]:block',
    /** The block of later steps: hidden until the coming steps flow on. */
    flows: 'hidden [@media(min-width:640px)_and_(min-height:416.02px)]:block min-[1024px]:min-[62rem]:block',
    /** The phone's second coming step: hidden where they flow on. */
    phoneOnly: '[@media(min-width:640px)_and_(min-height:416.02px)]:hidden min-[1024px]:min-[62rem]:hidden',
} as const;

/** Beside `PAGE_CLASS.behindDock`: where the ground is not calm over the whole width. */
export const BEHIND_DOCK_BEYOND_CLASS: Readonly<Record<NonNullable<CookingDockProps['beyond']>, string>> = {
    readingGround:
        '[@media(min-width:640px)_and_(min-width:40rem)_and_(max-height:416px)]:bg-reading-ground min-[1024px]:min-[62rem]:bg-[linear-gradient(to_right,var(--color-paper-calm)_704px,var(--color-reading-ground)_704px)]',
    paperCalm: '',
};

/** Each web class of a recipe with ten steps or more, where it differs: two digits need a wider margin. */
const TWO_DIGIT_CLASS = {
    ...PAGE_CLASS,
    previous: 'pe-[32px] ps-[max(80px,40px+2.25rem)]',
    noNumber: `[@media(max-width:20rem)]:hidden ${PAGE_CLASS.noNumber}`,
    now: 'pe-[16px] ps-[calc(24px+2.25rem)] [@media(max-width:20rem)]:ps-[16px]! [@media(min-width:640px)_and_(min-height:416.02px)]:pe-0 [@media(min-width:640px)_and_(min-height:416.02px)]:ps-[calc(8px+2.25rem)] [@media(min-width:640px)_and_(min-width:40rem)_and_(max-height:416px)]:pe-[24px] [@media(min-width:640px)_and_(min-width:40rem)_and_(max-height:416px)]:ps-[calc(32px+2.25rem)] min-[1024px]:min-[62rem]:pe-[32px]! min-[1024px]:min-[62rem]:ps-[max(80px,40px+2.25rem)]! [@media(min-width:640px)_and_(min-height:416.02px)]:mx-auto [@media(min-width:640px)_and_(min-height:416.02px)]:w-[min(640px,100%-48px)] min-[1024px]:min-[62rem]:mx-0! min-[1024px]:min-[62rem]:w-auto! [@media(min-width:640px)_and_(max-height:416px)_and_(max-width:39.99rem)]:pe-[24px]! [@media(min-width:640px)_and_(max-height:416px)_and_(max-width:39.99rem)]:ps-[24px]!',
    coming: 'pe-[16px] ps-[calc(24px+2.25rem)] [@media(max-width:20rem)]:ps-[16px]! [@media(min-width:640px)_and_(min-height:416.02px)]:pe-0 [@media(min-width:640px)_and_(min-height:416.02px)]:ps-[calc(8px+2.25rem)] [@media(min-width:640px)_and_(min-width:40rem)_and_(max-height:416px)]:px-[24px] min-[1024px]:min-[62rem]:pe-[32px]! min-[1024px]:min-[62rem]:ps-[max(80px,40px+2.25rem)]! [@media(min-width:640px)_and_(min-height:416.02px)]:mx-auto [@media(min-width:640px)_and_(min-height:416.02px)]:w-[min(640px,100%-48px)] min-[1024px]:min-[62rem]:mx-0! min-[1024px]:min-[62rem]:w-auto! [@media(min-width:640px)_and_(max-height:416px)_and_(max-width:39.99rem)]:pe-[24px]! [@media(min-width:640px)_and_(max-height:416px)_and_(max-width:39.99rem)]:ps-[24px]!',
    tickRow:
        '-ms-[calc(8px+2.25rem)] gap-[max(8px,8px+0.75rem)] [@media(max-width:20rem)]:ms-0! [@media(max-width:20rem)]:gap-[8px]! [@media(min-width:640px)_and_(min-height:416.02px)]:-ms-[calc(8px+2.25rem)] [@media(min-width:640px)_and_(min-height:416.02px)]:gap-[max(8px,8px+0.75rem)] min-[1024px]:min-[62rem]:-ms-[max(48px,8px+2.25rem)]! min-[1024px]:min-[62rem]:gap-[max(8px,48px-1.5rem,8px+0.75rem)]! [@media(min-width:640px)_and_(max-height:416px)_and_(max-width:39.99rem)]:ms-0 [@media(min-width:640px)_and_(max-height:416px)_and_(max-width:39.99rem)]:gap-[8px]',
} as const;

/** The web classes for a recipe of this many steps. */
export const pageClass = (stepCount: number): Readonly<Record<keyof typeof PAGE_CLASS, string>> =>
    stepCount < TWO_DIGITS_FROM ? PAGE_CLASS : TWO_DIGIT_CLASS;

/** The arrangement of the cooking page. */
export interface PageLayout {
    /** The width of the timer section, in px. */
    readonly sectionWidth: number;
    /** The width of the open section: the whole page where a narrow sideways one gives it that (spec 17). */
    readonly openSectionWidth: number;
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
 * @param stepCount - The recipe's steps: only the step number depends on it.
 * @returns What stands where. Pure.
 */
export function pageLayout({ width, height, scale }: CookingRoom, stepCount = 1): PageLayout {
    const room = { width, height, scale };
    const hasAside = hasAsideColumn(room);
    const sideways = isSideways(room);
    const wideForText = width >= BESIDE_MIN_EM * EM * scale;
    const comingFlowsOn = !sideways && width >= FLOWS_FROM_PX;
    const column = Math.min(COLUMN_PX, width - (comingFlowsOn ? EDGES.tablet : EDGES.phone));

    const sectionWidth = sideways ? width - SIDEWAYS_REST : column;

    return {
        sectionWidth,
        openSectionWidth: isNarrowSideways(room) ? width - 2 * SIDEWAYS_EDGE : sectionWidth,
        dockIsOneRow: sideways || hasAside,
        comingBeside: sideways && wideForText,
        hasAside,
        showsStepNumber:
            width > NUMBER_MIN_EM[stepCount < TWO_DIGITS_FROM ? 'oneDigit' : 'twoDigits'] * EM * scale &&
            (!sideways || wideForText),
        comingFlowsOn,
    };
}

/** The margin of the arrangement: the widest that applies. */
function marginOf({
    hasAside,
    dockIsOneRow,
    comingBeside,
    comingFlowsOn,
}: PageLayout): (typeof PADS)['phone' | 'tablet' | 'desktop' | 'sideways' | 'narrowSideways'] {
    if (hasAside) {
        return PADS.desktop;
    }

    if (comingBeside) {
        return PADS.sideways;
    }

    // One dock row with no ingredients column is a sideways page.
    if (dockIsOneRow) {
        return PADS.narrowSideways;
    }

    return comingFlowsOn ? PADS.tablet : PADS.phone;
}

/**
 * The pads for a room. A phone's count from the edge of the page, a tablet's from the edge of its column.
 *
 * @param room - The window less its safe areas, and the cook's text size.
 * @param stepCount - The recipe's steps: ten or more take a wider margin.
 * @returns What each block pads by. Pure.
 */
export function pageEdges(room: CookingRoom, stepCount = 1): PageEdges {
    const layout = pageLayout(room, stepCount);
    const { showsStepNumber, comingBeside, comingFlowsOn, hasAside } = layout;
    const margin = marginOf(layout);
    const afterDigits = margin.number + DIGITS_EM * EM * room.scale + DIGITS_GAP;
    const wordsStart = stepCount < TWO_DIGITS_FROM ? margin.start : afterDigits;
    // A desktop's margin holds two digits already, until the text grows.
    const numberedStart = hasAside && stepCount >= TWO_DIGITS_FROM ? Math.max(margin.start, afterDigits) : wordsStart;
    const now = { start: showsStepNumber ? numberedStart : margin.plain, end: margin.end };
    const column = comingFlowsOn && !hasAside ? Math.min(COLUMN_PX, room.width - EDGES.tablet) : undefined;

    return {
        now,
        coming: comingBeside ? PADS.beside : now,
        number: margin.number,
        column,
        pull: showsStepNumber ? now.start - margin.number : 0,
    };
}

/** What the header and the dock pad by, in px (designer2, D192). The end view takes the header's sides. */
export interface FrameEdges {
    readonly header: { readonly top: number; readonly side: number };
    readonly dock: { readonly top: number; readonly side: number; readonly bottom: number; readonly gap: number };
    /** The closed timer bar's pads and top corners (`PAGE_CLASS.section`, `.barAbove` and `.barUnder`). */
    readonly section: {
        readonly side: number;
        readonly above: number;
        readonly under: number;
        readonly corner: number;
    };
    /** The open timer section's sides, and its top strip with the grab bar's place in it. */
    readonly openSection: {
        readonly start: number;
        readonly end: number;
        readonly strip: number;
        readonly bar: number;
    };
}

/** Where the dock is one row it pads itself, and the section adds nothing. */
const ONE_ROW_SECTION = { side: 0, above: 0, under: 0, corner: 0 } as const;

/**
 * The frame's pads for a room, the native side of `PAGE_CLASS.header`, `.dock` and `.end`.
 *
 * @param room - The window less its safe areas, and the cook's text size.
 * @returns What the header and the dock pad by. Pure.
 */
export function frameEdges(room: CookingRoom): FrameEdges {
    const { hasAside, dockIsOneRow, comingFlowsOn } = pageLayout(room);

    if (hasAside) {
        return {
            header: { top: 24, side: 32 },
            dock: { top: 24, side: 32, bottom: 24, gap: 64 },
            section: ONE_ROW_SECTION,
            openSection: { start: 32, end: 0, strip: 12, bar: 8 },
        };
    }

    if (dockIsOneRow) {
        // 12 over the header only from 640 px of the cook's text: narrower, it pads as a phone does.
        const top = room.width >= 640 * room.scale ? 12 : 16;

        return {
            header: { top, side: 24 },
            dock: { top: 24, side: 24, bottom: 12, gap: 32 },
            section: ONE_ROW_SECTION,
            openSection: isNarrowSideways(room)
                ? { start: 24, end: 24, strip: 16, bar: 6 }
                : { start: 24, end: 0, strip: 8, bar: 8 },
        };
    }

    // A tablet's column stands in the middle, at least a tablet's side from each edge.
    const side = comingFlowsOn ? Math.max(EDGES.tablet / 2, (room.width - COLUMN_PX) / 2) : EDGES.phone / 2;

    const uprightTop = isNarrowPage(room.width, room.scale) ? 8 : 16;

    return {
        header: { top: comingFlowsOn ? 24 : uprightTop, side },
        dock: { top: 16, side, bottom: 16, gap: 16 },
        section: { side, above: 8, under: 12, corner: 24 },
        openSection: { start: side, end: side, strip: 12, bar: 8 },
    };
}

/**
 * The widths for a room.
 *
 * @param room - The window less its safe areas, and the cook's text size.
 * @param stepCount - The recipe's steps.
 * @returns What each block of words has. Pure.
 */
export function textWidths(room: CookingRoom, stepCount = 1): TextWidths {
    const { comingBeside, comingFlowsOn, hasAside } = pageLayout(room, stepCount);
    const { now, coming } = pageEdges(room, stepCount);
    const inside = (column: number, pads: Pads): number => column - pads.start - pads.end;

    if (comingBeside) {
        return {
            now: inside(Math.floor(room.width * (1 - COMING_SHARE)), now),
            // Less the line at its left edge.
            coming: inside(Math.floor(room.width * COMING_SHARE) - BESIDE_LINE_PX, coming),
        };
    }

    const unaided = comingFlowsOn ? Math.min(COLUMN_PX, room.width - EDGES.tablet) : room.width;
    const column = hasAside ? RECIPE_COLUMN_PX : unaided;

    return { now: inside(column, now), coming: inside(column, coming) };
}

/**
 * The space above the step: the gap between two blocks of the step's own text, at its drawn size.
 */
export const stepSpaceAbove = ({ scale }: CookingRoom): number =>
    gapFor('between', typeRole.stepText.lineHeight * scale);

/**
 * The step's column.
 *
 * @param room - The window less its safe areas, and the cook's text size.
 * @returns Its width where something stands beside it, else `undefined`. Pure.
 */
export function stepColumnWidth(room: CookingRoom): number | `${number}%` | undefined {
    const { comingBeside, hasAside } = pageLayout(room);

    if (hasAside) {
        return RECIPE_COLUMN_PX;
    }

    // Cast: `String` widens the number that the template's type names, and the scanners ask for `String`.
    return comingBeside ? (`${String(Math.round((1 - COMING_SHARE) * 100))}%` as `${number}%`) : undefined;
}

/**
 * Where the ground behind the dock's round corners stops being calm, the native side of `PAGE_CLASS.behindDock`.
 *
 * @param room - The window less its safe areas, and the cook's text size.
 * @returns The start of the other ground, in px; none where calm takes the width. Pure.
 */
export function behindDock(room: CookingRoom): number | undefined {
    const { comingBeside, hasAside } = pageLayout(room);

    if (hasAside) {
        return RECIPE_COLUMN_PX;
    }

    return comingBeside ? 0 : undefined;
}
