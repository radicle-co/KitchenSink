/**
 * @module @commise/ui/cooking-timer-row — the native timer row's frame, shared by the three rows: the body, then the
 *     actions. The frame is NOT `accessible` (that would fold its buttons into one element) and has no name of its own.
 *     Each action's frame is the touch floor (48 dp on Android), and the gap between two is `8 - (floor - 44)`, so
 *     their 44 circles sit 8 apart on both platforms and the frames never overlap. Styled with Tamagui only (ADR-0080).
 *
 * Presentational: props → JSX.
 */
import type { FC, ReactNode } from 'react';
import { styled, View } from 'tamagui';

import { ICON_BUTTON_CIRCLE_PX } from '../iconButton/props.js';
import { touchFloor } from '../layout/touchFloor.native.js';

/** The gap between two 44 circles, in points. */
const CIRCLE_GAP_PX = 8;

const Row = styled(View, {
    name: 'TimerRowFrame',
    flexDirection: 'row',
    alignItems: 'center',
});

/**
 * The row frame: its children in one line, apart by the circle gap.
 *
 * @componentKind render
 */
export const TimerRowFrame: FC<{ readonly children: ReactNode }> = ({ children }) => (
    <Row gap={CIRCLE_GAP_PX - (touchFloor() - ICON_BUTTON_CIRCLE_PX)}>{children}</Row>
);
