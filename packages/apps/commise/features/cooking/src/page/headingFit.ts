/**
 * @module page/headingFit — which words the header of the cooking page shows (spec section 8): the long place, else the
 * short one, else the short one beside the Ingredients sign alone.
 *
 * @pattern Specification — the first arrangement that fits
 */
import { labelWidth, type Labels } from '@commise/ui/label-fit';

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
const PADDING = 16;

/** A button's label size and leading, which grow with the text; its floor is the touch target (spec section 4). */
const LABEL = { size: 16, lineHeight: 24 } as const;
const TOUCH = 48;

/** The narrowest a button stands: a sign alone takes this. */
const floorAt = (scale: number): number => Math.max(TOUCH, LABEL.lineHeight * scale + 16);

const buttonWidth = (label: string, scale: number): number =>
    Math.max(floorAt(scale), labelWidth(label, 'interSemibold', LABEL.size * scale) + 2 * PADDING);

/**
 * @param input - The room and the header's words.
 * @returns The place to show, and whether Ingredients shows its word. Pure.
 */
export function headingFit({ room, words }: { readonly room: CookingRoom; readonly words: HeadingWords }): HeadingFit {
    const { place, ingredients } = words;
    const { scale } = room;
    const width = pageLayout(room).hasAside ? Math.min(RECIPE_COLUMN_PX, room.width) : room.width;
    // Exit is a sign alone beside the other one or two buttons.
    const taken = 2 * frameEdges(room).header.side + floorAt(scale) + GAP * (ingredients === undefined ? 1 : 2);
    const short = place.at(-1) ?? place[0];
    const arrangements = [
        ...place.map((label) => ({ place: label, ingredientsWord: ingredients !== undefined })),
        { place: short, ingredientsWord: false },
    ];

    const widthOf = (arrangement: HeadingFit): number => {
        const beside =
            ingredients === undefined
                ? 0
                : arrangement.ingredientsWord
                  ? buttonWidth(ingredients, scale)
                  : floorAt(scale);

        return taken + buttonWidth(arrangement.place, scale) + beside;
    };

    return (
        arrangements.find((arrangement) => widthOf(arrangement) <= width) ?? {
            place: short,
            ingredientsWord: false,
        }
    );
}
