/**
 * @module page/headingFit — which words the header of the cooking page shows (spec section 8): the long place, else the
 * short one, else the short one beside the Ingredients sign alone.
 *
 * @pattern Specification — the first arrangement that fits
 */
import { snugButtonWidth } from '@commise/ui/button';
import type { Labels } from '@commise/ui/label-fit';

import type { CookingRoom } from '../room/cookingRoom.js';
import { frameEdges, pageLayout, RECIPE_COLUMN_PX } from './pageLayout.js';

/** The header's words. `ingredients` is absent where the list stands beside the page. */
export interface HeadingWords {
    readonly place: Labels;
    readonly ingredients?: string;
}

export interface HeadingFit {
    readonly place: string;
    /** The Ingredients button shows its word, not its sign alone. */
    readonly ingredientsWord: boolean;
}

/** The gap between the header's buttons, and a button's own inline padding, in px at every text size. */
const GAP = 8;

/**
 * @param input - The room and the header's words.
 * @returns The place to show, and whether Ingredients shows its word. Pure.
 */
export function headingFit({ room, words }: { readonly room: CookingRoom; readonly words: HeadingWords }): HeadingFit {
    const { place, ingredients } = words;
    const { scale } = room;
    const width = pageLayout(room).hasAside ? Math.min(RECIPE_COLUMN_PX, room.width) : room.width;
    // Exit is a sign alone beside the other one or two buttons.
    const taken = 2 * frameEdges(room).header.side + snugButtonWidth(scale) + GAP * (ingredients === undefined ? 1 : 2);
    const short = place.at(-1) ?? place[0];
    const arrangements = [
        ...place.slice(0, 2).map((label) => ({ place: label, ingredientsWord: ingredients !== undefined })),
        // The forms after the second come only beside the sign alone.
        ...place.slice(1).map((label) => ({ place: label, ingredientsWord: false })),
    ];

    const widthBeside = ({ ingredientsWord }: HeadingFit): number => {
        if (ingredients === undefined) {
            return 0;
        }

        return ingredientsWord ? snugButtonWidth(scale, ingredients, true, 'mdSnug') : snugButtonWidth(scale);
    };

    const widthOf = (arrangement: HeadingFit): number => {
        return taken + snugButtonWidth(scale, arrangement.place, false, 'mdSnug') + widthBeside(arrangement);
    };

    return (
        arrangements.find((arrangement) => widthOf(arrangement) <= width) ?? {
            place: short,
            ingredientsWord: false,
        }
    );
}
