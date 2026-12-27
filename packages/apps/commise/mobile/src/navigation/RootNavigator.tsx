/**
 * @module navigation/RootNavigator — the app's navigation spine (ADR-0056; blueprint A6; `buildSpec.md` §3.5, §3.7).
 *
 * `BackInterceptProvider` → `NavigationContainer` → the root native stack: the tabs, then the focused tasks above them.
 * A pushed or task screen pops on Android Back and on the iOS edge swipe. Every routed screen contains its own crash
 * (`ScreenBoundary`), so the tab bar survives a screen that throws.
 *
 * ⛔ THE BACK-HANDLER ORDER IS LOAD-BEARING. React Native calls `hardwareBackPress` listeners LAST-REGISTERED FIRST, and
 * React runs a child's effects before its parent's — so a provider mounted INSIDE the container subscribes before the
 * container does and would be asked AFTER it: an open sheet's Back would pop the screen under it. Mounted OUTSIDE, the
 * provider subscribes last and is asked first: a sheet or a guarded editor gets first refusal, and a press nothing
 * claims falls through (`onUnhandled` → false) to React Navigation's own handler, which pops or leaves the app. The
 * blueprint drew it the other way round; this order is the one the subscription semantics require.
 *
 * ORCHESTRATION: the navigation's composition root; every screen below it is a route component.
 *
 * @pattern Composition root — the back-intercept chain, the navigation container, the snackbar host and the root stack
 */
import { useAuth } from '@clerk/expo';
import { DefaultTheme, NavigationContainer, type Theme as NavigationTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { BackInterceptProvider } from '@commise/ui/back-intercept';
import {
    PageFootContext,
    ReportFootHeightContext,
    ReportPageFootContext,
    type PageFootReport,
} from '@commise/ui/popup-insets';
import { SnackbarHost } from '@commise/ui/snackbar';
import { useTheme } from '@commise/ui/theme';
import { useCallback, useContext, useMemo, useState, type JSX } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { focusedRouteOf, ReportFocusedRootRouteContext, type FocusedRoute } from './focusedRootRoute.js';
import { navigationRef } from './navigationRef.js';
import type { RootStackParamList } from './routes.js';
import { ScreenBoundary } from './ScreenBoundary.js';
import { ScreenFrame } from './ScreenFrame.js';
import { TabsNavigator } from './TabsNavigator.js';
import { taskScreens } from './tasks.js';

const RootStack = createNativeStackNavigator<RootStackParamList>();

/** Props for {@link TaskLayout}. */
interface TaskLayoutProps {
    /** The task's route key: its screen's foot reports travel under it, so no task screen has to know its route. */
    readonly routeKey: string;
    readonly children: JSX.Element;
}

/** A focused task's frame: it owns the bottom edge, since no tab bar is under it, and contains its own crash. */
function TaskLayout({ routeKey, children }: TaskLayoutProps): JSX.Element {
    const report = useContext(ReportPageFootContext);
    // Stable, because a new reporter makes the screen report 0 and then its height again.
    const reportFoot = useCallback(
        (height: number) => {
            report({ routeKey, height });
        },
        [report, routeKey],
    );

    return (
        <ScreenFrame ownsBottom>
            <ReportFootHeightContext value={reportFoot}>
                <ScreenBoundary atHome={false}>{children}</ScreenBoundary>
            </ReportFootHeightContext>
        </ScreenFrame>
    );
}

/** The root stack's screen layout for the focused tasks. Module-level, so React Navigation gets one stable function. */
function taskLayout({
    route,
    children,
}: {
    readonly route: { readonly key: string };
    readonly children: JSX.Element;
}): JSX.Element {
    return <TaskLayout routeKey={route.key}>{children}</TaskLayout>;
}

/**
 * The app's navigation and its one snackbar host.
 *
 * @componentKind orchestration
 */
export function RootNavigator(): JSX.Element {
    // Whom the snackbars belong to: one showing never outlives the cook who raised it (sign-out, account change).
    const { userId } = useAuth();
    const { colors, scheme } = useTheme();
    const insets = useSafeAreaInsets();
    const [tabBarHeight, setTabBarHeight] = useState(0);
    const [dockHeights, setDockHeights] = useState<ReadonlyMap<string, number>>(new Map());
    const [focused, setFocused] = useState<FocusedRoute>({ name: 'Tabs' });
    const onTabs = focused.name === 'Tabs';
    const reportFocusedRoot = useContext(ReportFocusedRootRouteContext);
    // One height per route, so a screen covered by another keeps its own, and a report of 0 forgets the route.
    const reportDock = useCallback(({ routeKey, height }: PageFootReport) => {
        setDockHeights((heights) => {
            const next = new Map(heights);

            if (height > 0) {
                next.set(routeKey, height);
            } else {
                next.delete(routeKey);
            }

            return next;
        });
    }, []);

    // The snackbar keeps clear of the tab bar on the tabs. On a task it keeps clear of the home indicator, and of the
    // task's own bottom bar (the cooking foot, the editor's action bar) while the route that reported it is the focused one. The task's layout
    // pads the home indicator OUTSIDE the screen, so the foot's reported height is measured above it: the two add.
    const dockHeight = (focused.key === undefined ? undefined : dockHeights.get(focused.key)) ?? 0;
    const footHeight = onTabs ? tabBarHeight : insets.bottom + dockHeight;

    // Transparent scenes, so the root `AppCanvas` wash shows through (issue #145); the rest from the theme's roles.
    const theme = useMemo<NavigationTheme>(
        () => ({
            ...DefaultTheme,
            dark: scheme === 'dark',
            colors: {
                primary: colors.action,
                background: 'transparent',
                card: colors.paperRaised,
                text: colors.ink,
                border: colors.lineDivider,
                notification: colors.danger,
            },
        }),
        [colors, scheme],
    );

    return (
        <BackInterceptProvider onUnhandled={() => false}>
            <NavigationContainer
                ref={navigationRef}
                theme={theme}
                // `onReady` reports the route a fresh container opened on, so a gate that outlived a sign-out never
                // keeps the last session's focus.
                onReady={() => {
                    const route = focusedRouteOf(navigationRef.getRootState());

                    setFocused(route);
                    reportFocusedRoot(route.name);
                }}
                onStateChange={(state) => {
                    const route = focusedRouteOf(state);

                    setFocused(route);
                    reportFocusedRoot(route.name);
                }}
            >
                <PageFootContext value={footHeight}>
                    <ReportPageFootContext value={reportDock}>
                        <SnackbarHost subject={userId}>
                            <RootStack.Navigator
                                screenOptions={{
                                    headerShown: false,
                                    presentation: 'card',
                                    gestureEnabled: true,
                                    contentStyle: { backgroundColor: 'transparent' },
                                }}
                            >
                                <RootStack.Screen name="Tabs">
                                    {() => <TabsNavigator onTabBarHeight={setTabBarHeight} />}
                                </RootStack.Screen>
                                <RootStack.Group screenLayout={taskLayout}>{taskScreens(RootStack)}</RootStack.Group>
                            </RootStack.Navigator>
                        </SnackbarHost>
                    </ReportPageFootContext>
                </PageFootContext>
            </NavigationContainer>
        </BackInterceptProvider>
    );
}
