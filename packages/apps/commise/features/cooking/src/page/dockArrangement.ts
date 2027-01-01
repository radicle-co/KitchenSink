/**
 * @module page/dockArrangement — how the dock holds the timer section and the buttons (spec sections 4 and 17).
 *
 * @pattern Specification — one pure choice from the room and the section's view
 */
import type { CookingRoom } from '../room/cookingRoom.js';
import type { SectionBar } from '../timerSection/sectionView.js';
import { frameEdges, pageLayout } from './pageLayout.js';

/** What the section's view says of the dock. */
export interface DockSectionView {
    readonly kind: 'none' | 'closed' | 'open';
    readonly bar?: SectionBar;
}

export interface DockArrangement {
    readonly ground: 'paperRaised' | 'ringing';
    /** `padded`: the dock as without a timer. */
    readonly edges: 'padded' | 'bare';
    readonly flow: 'column' | 'row';
    /** The pads and the space above of what stands with the section in a bare dock. */
    readonly foot: { readonly start: number; readonly end: number; readonly top: number };
}

/**
 * The arrangement.
 *
 * @param room - The window less its safe areas, and the cook's text size.
 * @param view - The section's view.
 * @param headingBeside - The open section's heading stands beside the buttons.
 * @returns The dock's ground, edges and direction, and the pads of what stands with the section. Pure.
 */
export function dockArrangement(room: CookingRoom, view: DockSectionView, headingBeside: boolean): DockArrangement {
    const { dockIsOneRow } = pageLayout(room);
    const { side } = frameEdges(room).dock;
    const oneRow = dockIsOneRow && !headingBeside;
    const bare = view.kind === 'open' || (view.kind === 'closed' && !dockIsOneRow);
    const ringing = dockIsOneRow && view.kind === 'closed' && view.bar !== undefined && view.bar.kind !== 'counting';
    // The space above the buttons grows with the text (spec 17).
    const top = Math.ceil(Math.max(16, 18 * room.scale) / 4) * 4;

    return {
        ground: ringing ? 'ringing' : 'paperRaised',
        edges: bare ? 'bare' : 'padded',
        flow: view.kind === 'open' && oneRow ? 'row' : 'column',
        foot: dockIsOneRow ? { start: headingBeside ? side : 0, end: side, top: 0 } : { start: side, end: side, top },
    };
}
