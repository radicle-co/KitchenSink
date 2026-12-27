/**
 * @module @commise/ui/keyboard-avoider — the one keyboard rule for a screen or a modal's content
 * (`docs/design/compactHeightLayout.md` §9.2; `docs/design/ingredientSpecialization.md` §S8.1 "Keyboard: where the
 * sheet sits"). The only module in the apps that renders React Native's `KeyboardAvoidingView`
 * (`packages/tools/repoGuards/__tests__/keyboardAvoiderAdapterImports.test.ts`).
 *
 * The content is padded up by the part of it the keyboard covers, on both platforms. On iOS the keyboard overlays the
 * window. On Android this app's windows are edge to edge, the house `Modal`'s too (`navigationBarTranslucent`), and an
 * edge-to-edge window is not resized for the keyboard (E2 I6). React Native 0.86's `KeyboardAvoidingView` measures the
 * overlap from its own frame, so a window that does resize gets no padding and nothing is counted twice. That frame is
 * read relative to its parent and the keyboard's position on the screen, so the avoider sits in a box that starts at
 * the top of the window: a screen's root, a `SafeAreaView` that pads rather than moves, or a modal's backdrop. A page a
 * notice pushes down starts lower, so the push is counted (`PageTopOffsetContext`); a modal is not pushed. ⚠️ On
 * Android it pads only if React Native reports the keyboard while a modal window holds it, a device check owed.
 *
 * @pattern Adapter over React Native's `KeyboardAvoidingView` — one rule, owned once
 */
import { useContext, type FC, type ReactNode } from 'react';
import { KeyboardAvoidingView, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';

import { OverlayDepthContext } from '../overlay/overlayDepthContext.js';
import { PageTopOffsetContext } from '../syncNotice/pageTopContext.js';

/** Props for {@link KeyboardAvoider}. */
export interface KeyboardAvoiderProps {
    readonly style?: StyleProp<ViewStyle>;
    /** The box's own layout. The padding is inside it, so its height does not change with the keyboard. */
    readonly onLayout?: (event: LayoutChangeEvent) => void;
    readonly children: ReactNode;
}

/**
 * A `KeyboardAvoidingView` that pads its content above the keyboard. A render component.
 *
 * @componentKind render
 */
export const KeyboardAvoider: FC<KeyboardAvoiderProps> = ({ style, onLayout, children }) => {
    const pageOffset = useContext(PageTopOffsetContext);
    const inWindow = useContext(OverlayDepthContext) > 0;

    return (
        <KeyboardAvoidingView
            behavior="padding"
            keyboardVerticalOffset={inWindow ? 0 : pageOffset}
            style={style}
            {...(onLayout === undefined ? {} : { onLayout })}
        >
            {children}
        </KeyboardAvoidingView>
    );
};
