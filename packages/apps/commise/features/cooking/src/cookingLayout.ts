/**
 * @module cookingLayout — the widths and heights of the cooking surface, written once with the complete Tailwind class
 * each one drives. Tailwind builds only class text it can find, so a class is written whole here next to its number. A
 * test pins that each class contains its number.
 */

import { emsAcross } from '@commise/ui/line-fit';
import { spacing } from '@commise/ui/scale';

/** The centred column every cooking screen uses at 600 and wider, with its complete web class. */
export const COOKING_COLUMN = { maxPx: 680, webClassName: 'max-w-[680px]' } as const;

/**
 * The widest the Undo snackbar's bar draws over the step column when two panes show: 27.5rem, 440 px at the default
 * text size, in rem so it grows with the cook's text. Its source is the `.colStep .snack` rule (`max-width: 440px`) on
 * the owned board CookingModeDockRowWeb.
 */
export const SNACKBAR_COLUMN = { maxRem: 27.5 } as const;

/** The ingredients column at L2 and L3, pinned on the left of the step column, with its complete web class. */
export const INGREDIENTS_COLUMN = { px: 300, webClassName: 'w-[300px]' } as const;

/** The narrower centred column of the notice screens (load error, no steps, gone), with its complete web class. */
export const NOTICE_COLUMN = { maxPx: 480, webClassName: 'max-w-[480px]' } as const;

/**
 * Under 360 the place drops to its own full-width row and the Back and Next chevrons hide, so the labels keep their
 * width. Web writes the width in rem, 22.5 at 16 px a rem, so the rule also fires when the cook enlarges the text.
 * Native reads `maxPx`. The container-query classes are written whole, each holding its number. The top bar's
 * Ingredients button sits after the place when wide (`order-1`) and at the end of its row when narrow (`ms-auto`), in
 * one tree.
 */
export const NARROW_ROW = {
    maxPx: 360,
    maxRem: 22.5,
    placeWebClassName: '@max-[22.5rem]:basis-full',
    navWebClassName: '@max-[22.5rem]:[&_svg]:hidden',
    ingredientsWebClassName: '@min-[22.5rem]:order-1 @max-[22.5rem]:ms-auto',
} as const;

/**
 * Under 700 tall, the scroll budget, the pinned Next preview shows one line, ending in an ellipsis. The clamp is visual
 * only: the whole line stays in the text a screen reader reads. Native reads `maxHeightPx`. Web asks the HEIGHT OF THE
 * COOKING FRAME (a size container), in rem, so the rule also fires when the cook enlarges the text; the class is written
 * whole and holds its number.
 */
export const SHORT_SCREEN = {
    maxHeightPx: 700,
    maxHeightRem: 43.75,
    previewWebClassName: '[@container(height<43.75rem)]:line-clamp-1',
} as const;

/**
 * Under 40 rem tall, the Next preview leaves the pinned foot and becomes the last item of the scrolling step, so Back and
 * Next keep the room. Web asks the HEIGHT OF THE COOKING FRAME (a size container), in rem, so the rule also fires when
 * the cook enlarges the text. It draws the preview in both places and the container query shows one, so the server HTML
 * and the first client render agree and no script reads a size. Each class is written whole and holds its number.
 * Native reads `maxHeightPx` against the window height divided by the text scale. The preview is moved whole, never cut.
 */
export const PREVIEW_IN_BODY = {
    maxHeightPx: 640,
    maxHeightRem: 40,
    footWebClassName: '[@container(height<40rem)]:hidden',
    bodyWebClassName: 'hidden [@container(height<40rem)]:flex',
} as const;

/**
 * From 800 the ingredients sit in a column beside the step (L2 and L3); under it they open in a sheet (L1 and L1w). The
 * band decides which controls exist. Web decides it in CSS, because the screen can arrive in the server HTML and the
 * browser paints that before any script runs: `columnWebClassName` shows the column slot from the band, and
 * `narrowOnlyWebClassName` removes a control under it (`display: none` also leaves the accessibility tree). Both are in
 * em, so a cook with a larger default text size gets the one column sooner, like the rem rules above. The web script
 * (`webQuery`) only closes an open sheet when the band changes. Native has no server render and reads `minPx` against
 * its window width.
 */
export const TWO_COLUMN = {
    minPx: 800,
    minEm: 50,
    webQuery: '(min-width: 50em)',
    columnWebClassName: 'hidden min-[50em]:block',
    narrowOnlyWebClassName: 'min-[50em]:hidden',
} as const;

/**
 * @param widthPx - The window width in px.
 * @returns Whether the ingredients are a column beside the step. Pure.
 */
export function isTwoColumn(widthPx: number): boolean {
    return widthPx >= TWO_COLUMN.minPx;
}

/** The space each side of the native step body, between its column and a line row. */
export const STEP_GUTTER = { px: spacing[4], token: '$4' } as const;

/** The space between a native line row's box and its words. */
export const LINE_GAP = { px: spacing[3], token: '$3' } as const;

/**
 * The width of a native cooking line row: the step column (beside the ingredients column at two panes, less the side safe
 * areas, and at most the cooking column) less the step's gutters. Worked out from the window, so no row measures after layout.
 *
 * @param windowWidth - The window width in points.
 * @param sideInsets - The left and right safe-area insets together, which the frame pads.
 * @returns The row width in points. Pure.
 */
export function cookingRowWidth(windowWidth: number, sideInsets: number): number {
    const column = isTwoColumn(windowWidth) ? windowWidth - INGREDIENTS_COLUMN.px : windowWidth;

    return Math.min(column - sideInsets, COOKING_COLUMN.maxPx) - 2 * STEP_GUTTER.px;
}

/** The narrowest web page: 320 CSS px (WCAG 1.4.10) less an allowance for a classic scrollbar. */
const NARROWEST_WEB_PAGE_PX = 320 - 20;

/** The step's and the row's padding, .5rem each side, at 200% text. */
const WEB_LINE_PADDING_PX = 4 * spacing[4];

/**
 * The widest word, in em of `readingBody` at 200% text, that the narrowest web row always holds. A word no wider never
 * has to break, so the web sets only wider words apart.
 */
export const WIDE_WORD_EM = emsAcross(NARROWEST_WEB_PAGE_PX - WEB_LINE_PADDING_PX, 'readingBody', 2);
