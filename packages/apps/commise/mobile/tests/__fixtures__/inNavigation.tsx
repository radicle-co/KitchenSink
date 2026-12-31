/**
 * A screen test's stand-in for the navigation that holds the screen: the real container with no navigator, where a screen
 * that asks whether it is focused is told yes. A covered screen needs the real navigators
 * (`tests/navigation/recipeListCovered.native.test.tsx`).
 */
import { NavigationContainer } from '@react-navigation/native';
import type { ReactElement } from 'react';

/**
 * @param ui - The screen under test.
 * @returns It inside a navigation container.
 */
export function inNavigation(ui: ReactElement): ReactElement {
    return <NavigationContainer>{ui}</NavigationContainer>;
}
