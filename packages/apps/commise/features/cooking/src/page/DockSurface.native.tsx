/**
 * @module page/DockSurface (native) — the ground of the cooking page's foot. It reports its layout, so the one snackbar
 * host draws above it. It has no pads and no direction: a body that its parent nests has them.
 *
 * @pattern Policy — `pageLayout` says whether the dock is one row
 */
import { shadows } from '@commise/ui/shadows';
import { ToneScope } from '@commise/ui/tone-scope';
import type { FC } from 'react';
import { View } from 'react-native';
import { styled, YStack } from 'tamagui';

import { useCookingRoom } from '../room/useCookingRoom.native.js';
import { useReportDockHeight } from '../useReportDockHeight.native.js';
import type { CookingDockProps } from './dockProps.js';
import { behindDock } from './pageLayout.js';

// The measured foot is React Native's View: Tamagui's stacks measure by their own loop.
const FootArea = styled(View, { name: 'CookingDockFoot' });

const Ground = styled(YStack, {
    name: 'DockSurface',
    borderTopLeftRadius: '$xl',
    borderTopRightRadius: '$xl',
    borderTopWidth: 1,
    borderTopColor: '$raisedEdge',
    boxShadow: shadows.up,
    variants: {
        ground: {
            paperRaised: { backgroundColor: '$paperRaised' },
            ringing: { backgroundColor: '$ringing' },
        } satisfies Record<CookingDockProps['ground'], object>,
    } as const,
});

/**
 * The surface.
 *
 * @componentKind orchestration
 */
export const DockSurface: FC<CookingDockProps> = ({ ground, beyond = 'readingGround', maxHeight, children }) => {
    const onLayout = useReportDockHeight();
    const split = behindDock(useCookingRoom());

    return (
        <ToneScope tone={ground}>
            <FootArea onLayout={onLayout}>
                {/* The ground behind the round corners (D202). */}
                <YStack
                    testID="cooking-behind-dock"
                    position="absolute"
                    top={0}
                    bottom={0}
                    left={0}
                    right={0}
                    backgroundColor="$paperCalm"
                />
                {split === undefined ? null : (
                    <YStack
                        testID="cooking-beyond-dock"
                        position="absolute"
                        top={0}
                        bottom={0}
                        left={split}
                        right={0}
                        backgroundColor={beyond === 'readingGround' ? '$readingGround' : '$paperCalm'}
                    />
                )}
                <Ground testID="cooking-foot" ground={ground} maxHeight={maxHeight}>
                    {children}
                </Ground>
            </FootArea>
        </ToneScope>
    );
};
