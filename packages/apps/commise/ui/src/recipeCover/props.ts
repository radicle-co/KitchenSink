/**
 * @module @commise/ui/recipe-cover — the shared contract of the design-system `RecipeCover`
 * (`docs/design/uiOverhaul/buildSpec.md` §1.8): a recipe's photo, or its monogram when it has none.
 */
/**
 * The cover's shape: a 4:3 card, a 1:1 thumbnail, the 96 px band across a phone's detail hero, or the 128 px band of a
 * card whose width changes, such as a Home cooking card.
 */
export type CoverAspect = '4:3' | '1:1' | 'band' | 'card';

/** The cross-platform `RecipeCover` contract. */
export interface RecipeCoverProps {
    /** The recipe's id, which picks the monogram's tint, so a recipe looks the same everywhere. */
    readonly recipeId: string;
    /** The recipe's title, whose first letter the monogram shows. */
    readonly title: string;
    /** The cuisine, shown under the monogram's letter on a cover 96 px tall or taller. */
    readonly cuisine?: string;
    /** The photo. Without one the cover is a monogram (a Null Object for the missing photo). */
    readonly photoUrl?: string;
    /** The shape the caller reserves, so nothing moves as the image loads. */
    readonly aspect: CoverAspect;
    /**
     * Whether the monogram may show its cuisine. A caller that lays a chip over the cover says `false`, because text
     * never sits under a chip (§1.8). Defaults to `true`.
     */
    readonly showCuisine?: boolean;
}

/** The height from which a monogram shows its cuisine, in px or points (§1.8). */
export const CUISINE_FROM = 96;

/** The height of the `card` cover, in px or points. */
export const CARD_COVER_HEIGHT = 128;

/** The monogram letter's size, as a share of the cover's height (§1.8). */
export const LETTER_SHARE = 0.4;
