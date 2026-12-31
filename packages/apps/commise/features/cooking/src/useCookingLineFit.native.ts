/**
 * @module useCookingLineFit — the width a native cooking line row has, and the text scale it is drawn at, read from the
 * device so no screen hands them down and no row measures after layout (CL-651).
 *
 * @pattern Adapter — the window, the safe areas and the text scale in, the two facts a line fit needs out
 */
import { useTextScale } from '@commise/ui/text';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { cookingRowWidth } from './cookingLayout.js';

/** The row width in points, and the system text scale. */
export function useCookingLineFit(): { readonly rowWidth: number; readonly textScale: number } {
    const { width } = useWindowDimensions();
    const { left, right } = useSafeAreaInsets();
    const textScale = useTextScale();

    // A window not measured yet (0 wide) draws every line unfitted, rather than hyphenating each word.
    const rowWidth = width > 0 ? cookingRowWidth(width, left + right) : Number.POSITIVE_INFINITY;

    return { rowWidth, textScale };
}
