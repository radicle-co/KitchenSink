/**
 * @module page/CookingDockActions (native) — the two buttons at the foot of the cooking page: the quiet one first, the
 * one for the step forward last. Where they would not stand in one row with their glyphs, the glyphs go.
 *
 * @pattern Specification — `dockFit` decides the glyphs and the words
 */
import { Button } from '@commise/ui/button';
import type { FC } from 'react';
import { XStack, YStack } from 'tamagui';

import { nameOf } from '../cookingCopy.js';
import { COOKING_FORWARD_FOCUS_ID } from '../cookingFocusIds.js';
import { useCookingRoom } from '../room/useCookingRoom.native.js';
import { dockPairRoom, dockPrimaryLabel, dockShowsGlyphs } from './dockFit.js';
import { pageLayout, SIDEWAYS_DOCK_PX } from './pageLayout.js';
import type { CookingDockActionsProps } from './dockProps.js';

/**
 * The pair.
 *
 * @componentKind orchestration
 */
export const CookingDockActions: FC<CookingDockActionsProps> = ({ quiet, primary, disabled }) => {
    const room = useCookingRoom();
    const glyphs = dockShowsGlyphs(room, [quiet, primary]);
    const words = dockPrimaryLabel(room, [quiet, primary]);
    const { dockIsOneRow, hasAside } = pageLayout(room);
    const sideways = dockIsOneRow && !hasAside;

    return (
        <XStack
            role="navigation"
            collapsable={false}
            gap="$3"
            flexWrap="wrap"
            flexShrink={1}
            minWidth={sideways ? SIDEWAYS_DOCK_PX : 0}
            // A desktop's pair keeps the second column, with or without a section before it.
            {...(hasAside ? { width: dockPairRoom(room), marginStart: 'auto' } : { flexGrow: 1 })}
        >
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
            <YStack flexGrow={1} flexShrink={0}>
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
            </YStack>
        </XStack>
    );
};
