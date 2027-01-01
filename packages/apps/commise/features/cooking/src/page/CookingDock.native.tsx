/**
 * @module page/CookingDock (native) — the foot of the cooking page: the timer section, where there is one, and the two
 * buttons, which its parent nests. It reports its layout, so the one snackbar host draws above it.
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
import { behindDock, frameEdges, pageLayout } from './pageLayout.js';

// The measured foot is React Native's View: Tamagui's stacks measure by their own loop.
const FootArea = styled(View, { name: 'CookingDockFoot' });

const Ground = styled(YStack, {
    name: 'CookingDock',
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
        oneRow: { true: { flexDirection: 'row', alignItems: 'center' } },
    } as const,
});

/**
 * The dock.
 *
 * @componentKind orchestration
 */
export const CookingDock: FC<CookingDockProps> = ({
    ground,
    beyond = 'readingGround',
    edges = 'padded',
    flow = 'column',
    maxHeight,
    children,
}) => {
    const onLayout = useReportDockHeight();
    const room = useCookingRoom();
    const { dockIsOneRow } = pageLayout(room);
    const { top, side, bottom, gap } = frameEdges(room).dock;
    const split = behindDock(room);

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
                <Ground
                    testID="cooking-foot"
                    ground={ground}
                    oneRow={edges === 'padded' ? dockIsOneRow : flow === 'row'}
                    {...(edges === 'padded'
                        ? { paddingTop: top, paddingHorizontal: side, paddingBottom: bottom, gap }
                        : {})}
                    maxHeight={maxHeight}
                >
                    {children}
                </Ground>
            </FootArea>
        </ToneScope>
    );
};
