/**
 * @module stepColumnBand — the box the cooking snackbar fills when two panes draw, stated to the snackbar host as its
 * page column.
 */
import type { PageColumn } from '@commise/ui/popup-insets';

import { SNACKBAR_COLUMN } from './cookingLayout.js';

/** The whole viewport: no column narrower than it. */
const WHOLE_VIEWPORT: PageColumn = { left: 0, right: 0 };

/** What {@link stepColumnBandOf} reads. */
export interface StepColumnBandInput {
    /** The foot's left edge, in CSS px. */
    readonly footLeft: number;
    /** The foot's width, in CSS px; 0 or less when no foot draws. */
    readonly footWidth: number;
    /** The viewport's width without its scrollbar, which a `fixed` box's `right` is measured from. */
    readonly viewportWidth: number;
    /** The root font size, in CSS px: the cap and the gutter are written in rem. */
    readonly remPx: number;
    /** Whether the ingredients pane draws beside the step column. */
    readonly twoPane: boolean;
}

/**
 * The viewport px outside the band the snackbar fills.
 *
 * The host pads its region by 1rem (`px-4`) on each side, so the band is the bar's width plus one rem each side, and
 * the gutter here mirrors that padding; the end-to-end width check fails if the two drift. The bar is at most
 * `SNACKBAR_COLUMN.maxRem` wide and never wider than the foot less a gutter each side, centred on the foot.
 *
 * @param input - The foot's box, the viewport, the root font size and whether two panes draw.
 * @returns The offsets from the left and right edges to the band. The whole viewport when one pane draws or no foot
 *   does, so the bar sits as it does on any route that states no column. Pure.
 */
export function stepColumnBandOf({
    footLeft,
    footWidth,
    viewportWidth,
    remPx,
    twoPane,
}: StepColumnBandInput): PageColumn {
    if (!twoPane || footWidth <= 0) {
        return WHOLE_VIEWPORT;
    }

    const barWidth = Math.max(0, Math.min(SNACKBAR_COLUMN.maxRem * remPx, footWidth - 2 * remPx));
    const centre = footLeft + footWidth / 2;

    // Clamped: a foot scrolled sideways, or wider than the viewport, must not push the host off screen.
    return {
        left: Math.max(0, centre - barWidth / 2 - remPx),
        right: Math.max(0, viewportWidth - (centre + barWidth / 2 + remPx)),
    };
}
