/**
 * @module page/CookingHeading (native) — the header of the cooking page: Exit, the place and Ingredients, in the
 * words that fit the room.
 *
 * @pattern Specification — `headingFit` picks the words
 */
import { Button } from '@commise/ui/button';
import { Text } from '@commise/ui/text';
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
        place === undefined ? undefined : headingFit({ room, words: { place, ingredients: listButton?.label } });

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
            {fit === undefined ? null : (
                <Text typeRole="body" color="$ink" numberOfLines={1} alignSelf="center" aria-label={place?.[0]}>
                    {fit.place}
                </Text>
            )}
            {/* Nothing stands at the place's right: a box as wide as Exit keeps it in the middle. */}
            {listButton === undefined && fit !== undefined && !hasAside ? <XStack aria-hidden width={48} /> : null}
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
