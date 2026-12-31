/**
 * @module page/CookingDockActions (native) — the two buttons at the foot of the cooking page: the quiet one first, the
 * one for the step forward last. Where they would not stand in one row with their glyphs, the glyphs go.
 *
 * @pattern Policy — `dockShowsGlyphs` decides the glyphs
 */
import { Button } from '@commise/ui/button';
import type { FC } from 'react';
import { XStack, YStack } from 'tamagui';

import { nameOf } from '../cookingCopy.js';
import { COOKING_FORWARD_FOCUS_ID } from '../cookingFocusIds.js';
import { useCookingRoom } from '../room/useCookingRoom.native.js';
import { dockPrimaryLabel, dockShowsGlyphs } from './dockFit.js';
import { pageLayout } from './pageLayout.js';
import type { CookingDockActionsProps } from './dockProps.js';

/**
 * The pair.
 *
 * @componentKind orchestration
 */
export const CookingDockActions: FC<CookingDockActionsProps> = ({ quiet, primary, disabled }) => {
    const room = useCookingRoom();
    const glyphs = dockShowsGlyphs(room, [quiet, primary]);
    const words = dockPrimaryLabel(room, primary);
    const { dockIsOneRow, hasAside } = pageLayout(room);
    const sideways = dockIsOneRow && !hasAside;

    return (
        <XStack gap="$3" flexWrap="wrap" flexGrow={1} flexShrink={1} minWidth={sideways ? 340 : 0}>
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
                    accessibilityLabel={
                        primary.accessibilityLabel ?? (words === primary.label ? undefined : primary.label)
                    }
                >
                    {words}
                </Button>
            </YStack>
        </XStack>
    );
};
