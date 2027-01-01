/**
 * @module @commise/ui/snackbar — the box around the drawn native snackbar: the column that holds the bar at its width,
 * and the view the host measures.
 */
import type { FC, ReactNode, Ref } from 'react';
import { View } from 'react-native';
import { View as TamaguiView } from 'tamagui';

import { snackbarMaxWidth } from '../tokens/layout.js';

/** What the host passes. */
export interface SnackbarBarBoxProps {
    /** The measured view: React Native's own, which stretches to the bar. */
    readonly ref: Ref<View>;
    /** The bar's native layout changed. */
    readonly onLayout: () => void;
    readonly children: ReactNode;
}

/**
 * The bar's box.
 *
 * @componentKind render
 */
export const SnackbarBarBox: FC<SnackbarBarBoxProps> = ({ ref, onLayout, children }) => (
    <TamaguiView width="100%" maxWidth={snackbarMaxWidth}>
        <View ref={ref} collapsable={false} onLayout={onLayout}>
            {children}
        </View>
    </TamaguiView>
);
