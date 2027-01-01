'use client';

/**
 * @module page/CookingHeading — the header of the cooking page on web: Exit, the place and Ingredients, in the
 * words that fit the room. The server draws the smallest room, so CSS takes Ingredients out beside an ingredients
 * column before the browser's room is read.
 *
 * @pattern Specification — `headingFit` picks the words
 */
import { Button } from '@commise/ui/button';
import type { FC } from 'react';

import { useCookingRoom } from '../room/useCookingRoom.js';
import { headingFit } from './headingFit.js';
import type { CookingHeadingProps } from './headingProps.js';
import { PAGE_CLASS, pageLayout } from './pageLayout.js';

export type { CookingHeadingProps } from './headingProps.js';

/**
 * The header.
 *
 * @componentKind orchestration
 */
export const CookingHeading: FC<CookingHeadingProps> = ({ exit, place, ingredients }) => {
    const room = useCookingRoom();
    const { hasAside } = pageLayout(room);
    const listButton = hasAside ? undefined : ingredients;
    const fit =
        place === undefined ? undefined : headingFit({ room, words: { place, ingredients: listButton?.label } });

    return (
        <header className={`flex justify-between gap-[8px] ${PAGE_CLASS.header}`}>
            <Button variant="soft" size="lgSnug" icon="x" accessibilityLabel={exit.name} onPress={exit.onPress}>
                {hasAside ? exit.label : null}
            </Button>
            {fit === undefined ? null : (
                <p className="self-center whitespace-nowrap text-body text-ink">
                    {fit.place === place?.[0] ? (
                        fit.place
                    ) : (
                        // A screen reader gets the whole place where the eye gets the short one.
                        <>
                            <span className="sr-only">{place?.[0]}</span>
                            <span aria-hidden="true">{fit.place}</span>
                        </>
                    )}
                </p>
            )}
            {listButton === undefined && fit !== undefined && !hasAside ? (
                // Nothing stands at the place's right: a box as wide as Exit keeps it in the middle.
                <span aria-hidden="true" className={`w-[48px] ${PAGE_CLASS.phoneOnlyAside}`} />
            ) : null}
            {listButton === undefined ? null : (
                <div className={PAGE_CLASS.phoneOnlyAside}>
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
                </div>
            )}
        </header>
    );
};
