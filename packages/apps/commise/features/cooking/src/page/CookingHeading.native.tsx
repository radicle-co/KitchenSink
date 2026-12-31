/**
 * @module page/CookingHeading (native) — the header of the cooking page: Exit, the steps button and Ingredients, in the
 * words that fit the room.
 *
 * @pattern Specification — `headingFit` picks the words
 */
import { Button } from '@commise/ui/button';
import type { FC } from 'react';
import { XStack } from 'tamagui';

import { useCookingRoom } from '../room/useCookingRoom.native.js';
import { headingFit } from './headingFit.js';
import type { CookingHeadingProps } from './headingProps.js';
import { frameEdges, pageLayout, RECIPE_COLUMN_PX } from './pageLayout.js';

export type { CookingHeadingProps } from './headingProps.js';

/**
 * The header.
 *
 * @componentKind orchestration
 */
export const CookingHeading: FC<CookingHeadingProps> = ({ exit, place, ingredients }) => {
    const room = useCookingRoom();
    const { hasAside } = pageLayout(room);
    const { top, side } = frameEdges(room).header;
    const listButton = hasAside ? undefined : ingredients;
    const fit =
        place === undefined
            ? undefined
            : headingFit({ room, words: { place: place.labels, ingredients: listButton?.label } });
    const shown = fit === undefined ? 0 : (place?.labels.indexOf(fit.place) ?? 0);

    return (
        <XStack
            justifyContent="space-between"
            gap="$2"
            paddingHorizontal={side}
            paddingTop={top}
            width="100%"
            maxWidth={hasAside ? RECIPE_COLUMN_PX : undefined}
        >
            <Button variant="soft" size="lgSnug" icon="x" accessibilityLabel={exit.name} onPress={exit.onPress}>
                {hasAside ? exit.label : null}
            </Button>
            {place === undefined || fit === undefined ? null : (
                <Button
                    variant="soft"
                    size="lgSnug"
                    accessibilityLabel={place.names[shown]}
                    expanded={place.expanded}
                    onPress={place.onPress}
                >
                    {fit.place}
                </Button>
            )}
            {listButton === undefined ? null : (
                <Button
                    variant="soft"
                    size="lgSnug"
                    icon="listChecks"
                    accessibilityLabel={listButton.label}
                    expanded={listButton.expanded}
                    onPress={listButton.onPress}
                >
                    {(fit?.ingredientsWord ?? true) ? listButton.label : null}
                </Button>
            )}
        </XStack>
    );
};
