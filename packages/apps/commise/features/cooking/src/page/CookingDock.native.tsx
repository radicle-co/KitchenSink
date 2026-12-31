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
import { pageLayout } from './pageLayout.js';

export type NativeCookingDockProps = CookingDockProps & {
    /** The measured foot: a native view has no ref for the snackbar host to read. */
    readonly onLayout?: ComponentProps<typeof YStack>['onLayout'];
};

const Ground = styled(YStack, {
    name: 'CookingDock',
    gap: '$4',
    padding: '$4',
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
    const { dockIsOneRow } = pageLayout(useCookingRoom());

    return (
        <Ground testID="cooking-foot" ground={ground} oneRow={dockIsOneRow} onLayout={onLayout}>
            {children}
        </Ground>
    );
};
