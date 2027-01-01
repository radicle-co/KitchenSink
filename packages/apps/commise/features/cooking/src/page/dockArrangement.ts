/**
 * @module page/dockArrangement — how the dock holds the timer section and the buttons (spec sections 4 and 17).
 *
 * @pattern Specification — one pure choice from the room and the section's view
 */
import type { CookingRoom } from '../room/cookingRoom.js';
import { footPadsOf } from '../timerSection/openLayout.js';
import type { SectionBar } from '../timerSection/sectionView.js';
import { frameEdges, pageLayout } from './pageLayout.js';

/** What the section's view says of the dock. */
export interface DockSectionView {
    readonly kind: 'none' | 'closed' | 'open';
    readonly bar?: Pick<SectionBar, 'kind'>;
}

export interface DockArrangement {
    readonly ground: 'paperRaised' | 'ringing';
    /**
     * `openRow`: the open section stands beside the buttons. `openStack`: it stands over the heading and the buttons.
     * `body`: everything else, which arranges itself from the page.
     */
    readonly body: 'body' | 'openRow' | 'openStack';
    /** The width of the open section where it stands beside the buttons (px). */
    readonly sectionWidth: number;
    /** The space above the buttons, where the section stands over them (px). */
    readonly footTop: number | undefined;
}

/**
 * The arrangement.
 *
 * @param room - The window less its safe areas, and the cook's text size.
 * @param view - The section's view.
 * @param headingBeside - The open section's heading stands beside the buttons.
 * @returns The dock's ground and body, and the two measures its parts take. Pure.
 */
export function dockArrangement(room: CookingRoom, view: DockSectionView, headingBeside: boolean): DockArrangement {
    const { dockIsOneRow, openSectionWidth } = pageLayout(room);
    const open = view.kind === 'open';
    const ringing = dockIsOneRow && view.kind === 'closed' && view.bar !== undefined && view.bar.kind !== 'counting';
    let body: DockArrangement['body'] = 'body';

    if (open && headingBeside) {
        body = 'openStack';
    } else if (open && dockIsOneRow) {
        body = 'openRow';
    }

    return {
        ground: ringing ? 'ringing' : 'paperRaised',
        body,
        sectionWidth: frameEdges(room).openSection.start + openSectionWidth,
        footTop: view.kind !== 'none' && (headingBeside || !dockIsOneRow) ? footPadsOf(room).top : undefined,
    };
}
