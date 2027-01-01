/**
 * @module startFit — what Start, or the line in its place, shows in the step's column (spec 6 and 18.3): the clock goes
 * first, then the short words come.
 *
 * @pattern Specification — one pure rule: each part takes its next form only when the one before does not fit
 */
import { BUTTON_GLYPH_SIZE, BUTTON_LABEL_ROLE } from '@commise/ui/button';
import type { IconName } from '@commise/ui/icon';
import { labelWidth } from '@commise/ui/label-fit';
import { typeRole } from '@commise/ui/typography';

import { textWidths } from '../page/pageLayout.js';
import type { CookingRoom } from '../room/cookingRoom.js';
import type { StartOffer } from './startOffer.js';

/** Start is as wide as the step's column, at most this. */
const MAX_WIDTH = 360;

/** What the words keep clear at each side. */
const SIDE = 8;

/** Between the clock and the words. */
const GLYPH_GAP = 8;

/** Where Start stands: the page and the recipe's steps, which decide the step's column. */
export interface StartSpace {
    readonly room: CookingRoom;
    readonly stepCount: number;
}

/** The words Start or its line draws, and the clock where it fits. */
export interface StartForm {
    readonly words: string;
    readonly glyph: IconName | undefined;
}

/**
 * The form of an offer's words.
 *
 * @param offer - Start, the started line or the done line.
 * @param space - The page and the recipe's steps.
 * @returns The first form that fits, else the shortest. Pure.
 */
export function startFit(offer: Exclude<StartOffer, { kind: 'none' }>, { room, stepCount }: StartSpace): StartForm {
    const [full, short] = offer.kind === 'start' ? offer.labels : offer.words;
    const width = Math.min(MAX_WIDTH, textWidths(room, stepCount).now) - 2 * SIDE;
    const clock = BUTTON_GLYPH_SIZE * room.scale + GLYPH_GAP;
    const fits = ({ words, glyph }: StartForm): boolean =>
        labelWidth(words, 'interSemibold', typeRole[BUTTON_LABEL_ROLE].size * room.scale) +
            (glyph === undefined ? 0 : clock) <=
        width;
    const whole: StartForm = { words: full, glyph: 'timer' };
    const bare: StartForm = { words: full, glyph: undefined };
    const last: StartForm = { words: short ?? full, glyph: undefined };

    return [whole, bare].find(fits) ?? last;
}
