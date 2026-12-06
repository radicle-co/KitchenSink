/**
 * @module @commise/features-recipes/rating — the READ-ONLY rating variant (FR-013, Sc8), native leaf.
 *
 * The React Native peer of the web `RecipeRatingDisplay` — same contract: shown on the viewer's OWN recipe,
 * the community aggregate plus a stated reason the input is withheld. Renders NOTHING interactive; the
 * backend guard is the real enforcement and the orchestrating container never mounts this on a rateable
 * recipe (see `ratingModeFor`).
 *
 * @pattern Layout slot — fills the tail of the shared native `RatingSection` scaffold with the own-recipe note,
 *     which the container picks through `ratingModeFor`.
 */
import { useMessages } from '@commise/i18n/react';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';

import { recipeRatingMessages } from './messages.js';
import { RatingSection } from './RatingSection.native.js';
import type { RecipeRatingDisplayProps } from './model.js';

/**
 * The read-only rating variant.
 *
 * @param props - The community aggregate values.
 * @returns The rating section with the own-recipe note.
 * @componentKind orchestration
 */
export const RecipeRatingDisplay: FC<RecipeRatingDisplayProps> = ({ average, ratingCount }) => {
    const { rating } = useMessages(recipeRatingMessages);

    return (
        <RatingSection average={average} ratingCount={ratingCount}>
            <Text typeRole="meta" color="$inkMuted">
                {rating.ownRecipeNote}
            </Text>
        </RatingSection>
    );
};
