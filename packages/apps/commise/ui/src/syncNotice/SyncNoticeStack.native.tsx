/**
 * @module @commise/ui/sync-notice — the native notice stack: the in-flow column above the navigator.
 *
 * ⛔ IT TAKES THE TOP SAFE-AREA INSET WHILE A NOTICE SHOWS (`docs/design/offlineNotice.md` §7). Once mounted above the
 * navigator the notice is the topmost element, and a card drawn under the status bar drops out of the accessibility
 * hierarchy. The page below pads no top meanwhile (`PageTopTakenContext`), so the gap under the last notice is this
 * column's own, stated here once. With nothing showing the column pads nothing and takes no space.
 *
 * ⛔ IN FLOW, NEVER ABSOLUTE: a sibling in a column gives the screens below less height, so clipping is structurally
 * impossible.
 *
 * An orchestration component: it measures its column and reports the height to its host.
 *
 * @pattern Adapter over a Tamagui-styled `View` and the safe-area insets
 */
import { useLayoutEffect, useRef, type FC } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { styled } from 'tamagui';

import type { SyncNoticeStackProps } from './props.js';

/** The column: React Native's own `View`, whose `onLayout` the host measures it by. */
const NoticeColumn = styled(View, { name: 'SyncNoticeColumn', gap: '$2' });

/**
 * The notices, in a column that owns the top inset while any of them shows.
 *
 * @componentKind orchestration
 */
export const SyncNoticeStack: FC<SyncNoticeStackProps> = ({ active, onHeightChange, children }) => {
    const { top } = useSafeAreaInsets();
    // A ref, the sanctioned kind: reading a host node's size as it commits has no declarative form.
    const column = useRef<View>(null);

    // ⛔ @sideEffect Reports at the commit as well as from `onLayout`. React Native's keyboard box reads the page's offset in
    // the page's own layout event, which arrives with this column's, so an offset set only by `onLayout` would be one
    // keyboard event late: a notice that came or went while the cook typed left the padding wrong by its height.
    useLayoutEffect(() => {
        column.current?.measure((_x, _y, _width, height) => onHeightChange?.(height));
    }, [active, children, onHeightChange]);

    return (
        <NoticeColumn
            ref={column}
            collapsable={false}
            paddingTop={active ? top : 0}
            paddingBottom={active ? '$2' : 0}
            onLayout={(event) => onHeightChange?.(event.nativeEvent.layout.height)}
        >
            {children}
        </NoticeColumn>
    );
};
