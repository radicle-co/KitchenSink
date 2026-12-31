/**
 * @module page/CookingDock (native) — the foot of the cooking page: the timer section, where there is one, and the two
 * buttons, which its parent nests. It reports its layout, so the one snackbar host draws above it.
 *
 * @pattern Policy — `pageLayout` says whether the dock is one row
 */
import type { ComponentProps, FC } from 'react';
import { styled, YStack } from 'tamagui';

import { useCookingRoom } from '../room/useCookingRoom.native.js';
import type { CookingDockProps } from './dockProps.js';
import { frameEdges, pageLayout } from './pageLayout.js';

export type NativeCookingDockProps = CookingDockProps & {
    /** The measured foot: a native view has no ref for the snackbar host to read. */
    readonly onLayout?: ComponentProps<typeof YStack>['onLayout'];
};

const Ground = styled(YStack, {
    name: 'CookingDock',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    variants: {
        ground: {
            paperRaised: { backgroundColor: '$paperRaised' },
            ringing: { backgroundColor: '$ringing' },
        } satisfies Record<CookingDockProps['ground'], object>,
        oneRow: { true: { flexDirection: 'row', alignItems: 'center' } },
    } as const,
});

/**
 * The dock.
 *
 * @componentKind orchestration
 */
export const CookingDock: FC<NativeCookingDockProps> = ({ ground, children, onLayout }) => {
    const room = useCookingRoom();
    const { dockIsOneRow } = pageLayout(room);
    const { top, side, bottom, gap } = frameEdges(room).dock;

    return (
        <Ground
            testID="cooking-foot"
            ground={ground}
            oneRow={dockIsOneRow}
            onLayout={onLayout}
            paddingTop={top}
            paddingHorizontal={side}
            paddingBottom={bottom}
            gap={gap}
        >
            {children}
        </Ground>
    );
};
