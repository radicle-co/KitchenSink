'use client';

/**
 * @module page/CookingDockActions — the two buttons at the foot of the cooking page (web): the quiet one first, the one
 * for the step forward last. Where they would not stand in one row with their glyphs, the glyphs go and the words stay.
 *
 * @pattern Specification — `dockFit` decides the glyphs and the words
 */
import { Button } from '@commise/ui/button';
import type { FC } from 'react';

import { nameOf } from '../cookingCopy.js';
import { COOKING_FORWARD_FOCUS_ID } from '../cookingFocusIds.js';
import { useCookingRoom } from '../room/useCookingRoom.js';
import { dockPrimaryLabel, dockShowsGlyphs } from './dockFit.js';
import type { CookingDockActionsProps } from './dockProps.js';
import { PAGE_CLASS } from './pageLayout.js';

/**
 * The pair.
 *
 * @componentKind orchestration
 */
export const CookingDockActions: FC<CookingDockActionsProps> = ({ quiet, primary, disabled }) => {
    const room = useCookingRoom();
    const glyphs = dockShowsGlyphs(room, [quiet, primary]);
    const words = dockPrimaryLabel(room, [quiet, primary]);

    return (
        <nav className={PAGE_CLASS.pair}>
            <Button
                variant="raised"
                size="lgSnug"
                icon={glyphs ? quiet.icon : undefined}
                disabled={disabled}
                onPress={quiet.onPress}
                {...nameOf(quiet)}
            >
                {quiet.label}
            </Button>
            <div className="flex max-w-full shrink-0 grow basis-auto flex-col">
                <Button
                    size="lgSnug"
                    width="fill"
                    icon={glyphs ? (primary.icon ?? null) : null}
                    iconPlacement="end"
                    disabled={disabled}
                    onPress={primary.onPress}
                    focusId={COOKING_FORWARD_FOCUS_ID}
                    accessibilityLabel={primary.accessibilityLabel}
                    {...(primary.description === undefined ? {} : { description: primary.description })}
                >
                    {words}
                </Button>
            </div>
        </nav>
    );
};
