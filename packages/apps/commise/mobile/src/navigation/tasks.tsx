/**
 * @module navigation/tasks — the focused tasks, on the ROOT stack above the tabs, so the tab bar hides by construction
 * (`docs/design/uiOverhaul/buildSpec.md` §3.5): the one-page editor (create, edit; slice 7). Paste a list lives inside
 * its Ingredients section since slice 8. Each route ADAPTS its params and the navigator's intents to the screen's
 * callback props.
 *
 * ORCHESTRATION: each route binds a screen to the navigator; the screens stay unaware of it.
 *
 * The editor keeps the iOS edge swipe and Android Back: it saves continuously, so leaving loses no text (§7.12). A photo
 * not uploaded yet is the one thing a leave can lose, so while one is pending `PreventLeave` holds every leave and asks.
 *
 * @pattern Adapter — route params and navigator intents → each screen's callback props
 */
import { editorMessages, finishedNoticeOf, type EditorFinish, type PrivateRefusal } from '@commise/features-recipes';
import { foodPageMessages } from '@commise/features-recipes/food-page';
import { FoodDetailScreen } from '@commise/features-recipes/food-page/mobile';
import { useMessages } from '@commise/i18n/react';
import { useIsOffline } from '@commise/query';
import { useSnackbar } from '@commise/ui/snackbar';
import { StackActions } from '@react-navigation/native';
import type { NativeStackScreenProps, createNativeStackNavigator } from '@react-navigation/native-stack';
import { useCallback, useEffect, type JSX } from 'react';

import { CookingModeScreen } from '../screens/CookingModeScreen.js';
import { RecipeEditorScreen } from '../screens/RecipeEditorScreen.js';
import { routesToEditorOf, routesToTopEditor } from './cookingStack.js';
import { navigationRef, resetRootStack } from './navigationRef.js';
import { PreventLeave } from './PreventLeave.js';
import type { RootStackParamList } from './routes.js';

/** A root stack screen's props. */
type TaskProps<Name extends keyof RootStackParamList> = NativeStackScreenProps<RootStackParamList, Name>;

/**
 * The editor's leave subscription on this route: React Navigation's `beforeRemove`. ONE function for the route's life
 * (the screen's `navigation` object is stable), so the editor's subscription is made once, not on every render.
 */
function useLeaveSubscription(
    navigation: TaskProps<'RecipeCreate'>['navigation'] | TaskProps<'RecipeEdit'>['navigation'],
): (listener: () => void) => () => void {
    return useCallback((listener: () => void) => navigation.addListener('beforeRemove', listener), [navigation]);
}

/**
 * Tell the cook how the editor finished (E8; build spec §7.8). The snackbar host sits above the stack, so the message
 * survives the editor leaving and shows over the recipe the cook lands on. It says only the outcome: a refused Private
 * is said on the recipe page, inline (§6.4), through the `privateRefused` route param.
 *
 * @returns A function to call with the outcome. @sideEffect Shows a snackbar.
 */
function useFinishedNotice(): (finish: EditorFinish) => void {
    const { show } = useSnackbar();
    const copy = useMessages(editorMessages);

    return useCallback((finish) => show({ message: finishedNoticeOf(finish, copy) }), [copy, show]);
}

/**
 * The recipe page's route param for a finish whose Private was refused (§6.4), or nothing.
 *
 * @param finish - How the editor finished.
 * @returns `{ privateRefused }` when it was refused, else an empty object. Pure.
 */
function refusalParam(finish: EditorFinish): { readonly privateRefused?: PrivateRefusal } {
    return finish.privateRefused === undefined ? {} : { privateRefused: finish.privateRefused };
}

/**
 * Create a recipe in the one-page editor (slice 7). Once published, its detail opens on the Recipes tab with the list
 * BENEATH it (`initial: false`), so Back lands on the list rather than dead-ending.
 */
function RecipeCreateRoute({ navigation, route }: TaskProps<'RecipeCreate'>): JSX.Element {
    // `pop: true`: back to My recipes, never a push over it. A discarded recipe's detail under the list would otherwise
    // stay in the Recipes stack, and Back from My recipes would land on a recipe that no longer exists.
    const toRecipes = (): void =>
        navigation.popTo('Tabs', { screen: 'recipes', params: { screen: 'RecipesRoot', pop: true } });
    const subscribeToLeave = useLeaveSubscription(navigation);
    const tell = useFinishedNotice();

    return (
        <RecipeEditorScreen
            {...(route.params?.section === undefined ? {} : { section: route.params.section })}
            openPaste={route.params?.paste === true}
            onFinished={(recipeId, finish) => {
                navigation.popTo('Tabs', {
                    screen: 'recipes',
                    params: {
                        screen: 'RecipeDetail',
                        params: { recipeId, ...refusalParam(finish) },
                        initial: false,
                    },
                });
                tell(finish);
            }}
            onClose={() => navigation.goBack()}
            onDiscarded={toRecipes}
            subscribeToLeave={subscribeToLeave}
            renderLeaveGuard={(guard) => <PreventLeave {...guard} />}
            onOpenFood={(foodId) => navigation.push('FoodDetail', { foodId, from: 'editor' })}
        />
    );
}

/** Edit a recipe in the one-page editor; publishing, saving changes or closing returns to where it was opened. */
function RecipeEditRoute({ navigation, route }: TaskProps<'RecipeEdit'>): JSX.Element {
    const subscribeToLeave = useLeaveSubscription(navigation);
    const tell = useFinishedNotice();
    const hasLine = route.params.line !== undefined;

    // A deep link's line address is read once, by the editor's first render. It is let go of after that, as the web
    // strips its hash: left in the params it would outlive the line it named.
    // @sideEffect Clears the `line` route param once the editor has been handed it.
    useEffect(() => {
        if (hasLine) {
            navigation.setParams({ line: undefined });
        }
    }, [hasLine, navigation]);

    return (
        <RecipeEditorScreen
            recipeId={route.params.recipeId}
            {...(route.params.section === undefined ? {} : { section: route.params.section })}
            {...(route.params.line === undefined ? {} : { line: route.params.line })}
            onFinished={(recipeId, finish) => {
                if (finish.privateRefused === undefined) {
                    navigation.goBack();
                } else {
                    // The recipe's detail is beneath the editor: pop back to THAT entry and hand it the refusal, rather
                    // than push a second copy of it. `pop: true` goes to the existing entry of that screen.
                    navigation.popTo('Tabs', {
                        screen: 'recipes',
                        params: { screen: 'RecipeDetail', params: { recipeId, ...refusalParam(finish) }, pop: true },
                    });
                }

                tell(finish);
            }}
            onClose={() => navigation.goBack()}
            onDiscarded={() =>
                navigation.popTo('Tabs', { screen: 'recipes', params: { screen: 'RecipesRoot', pop: true } })
            }
            subscribeToLeave={subscribeToLeave}
            renderLeaveGuard={(guard) => <PreventLeave {...guard} />}
            onOpenFood={(foodId) => navigation.push('FoodDetail', { foodId, from: 'editor' })}
        />
    );
}

/**
 * The author's food page, above the editor or Your foods (ADR-0056 item 2). Back pops it, so the screen beneath is exactly
 * as the cook left it, and no editor leave, checkpoint or discard fires: this route is pushed on the root stack, which the
 * editor does not own. Edit opens the same edit sheet as the editor (a follow-up: see `useFoodPage`'s host).
 */
function FoodDetailRoute({ navigation, route }: TaskProps<'FoodDetail'>): JSX.Element {
    const m = useMessages(foodPageMessages);
    const back =
        route.params.from === 'editor'
            ? m.backToEditor
            : route.params.from === 'recipe'
              ? m.backToRecipe
              : { label: m.yourFoods.title, parent: m.yourFoods.title };
    const goBack = (): void => navigation.goBack();
    const offline = useIsOffline();

    return (
        <FoodDetailScreen
            foodId={route.params.foodId}
            back={{ label: back.label, parent: back.parent, onPress: goBack }}
            leaveLabel={back.label}
            onLeave={goBack}
            offline={offline}
        />
    );
}

/**
 * Cooking mode. It sits on the root stack above the tabs, so leaving POPS it onto the recipe page it was started from.
 * Edit goes back to that recipe's editor when one lies under it (an alert's tap can put cooking mode over an editor),
 * and else REPLACES cooking mode with the editor, and Home pops to the Home tab, so Back from where the cook lands never re-enters it,
 * and a step pushes nothing. The edge-swipe is off on the screen's options. The cooking screen takes Android Back
 * itself, so it leaves like the Back control and says what Exit says.
 */
function CookingModeRoute({ navigation, route }: TaskProps<'CookingMode'>): JSX.Element {
    const { recipeId } = route.params;

    /** Closes what covers the top editor, this screen too: iOS shows no question from a covered screen. */
    const uncoverEditor = (): boolean => {
        const toTop = routesToTopEditor(navigation.getState().routes);

        if (toTop !== undefined) {
            resetRootStack(toTop);
        }

        return toTop !== undefined;
    };

    const edit = (): void => {
        const routes = routesToEditorOf(navigation.getState().routes, recipeId);

        if (routes === undefined) {
            navigation.replace('RecipeEdit', { recipeId });
        } else {
            uncoverEditor();
            resetRootStack(routes);
        }
    };

    const goHome = (): void => {
        const home = { screen: 'home', params: { screen: 'HomeRoot', pop: true } } as const;

        if (uncoverEditor()) {
            // The leave is sent from the root: this screen is gone by then.
            navigationRef.dispatch(StackActions.popTo('Tabs', home));
        } else {
            navigation.popTo('Tabs', home);
        }
    };

    return (
        <CookingModeScreen
            recipeId={recipeId}
            routeKey={route.key}
            onLeave={() => navigation.goBack()}
            onEdit={edit}
            onHome={goHome}
        />
    );
}

/** The root stack navigator the tasks register on. */
type RootStack = ReturnType<typeof createNativeStackNavigator<RootStackParamList>>;

/**
 * The focused-task screens, for the root stack to register.
 *
 * @param Stack - The root stack navigator.
 * @returns The task screens.
 */
export function taskScreens(Stack: RootStack): JSX.Element {
    return (
        <>
            <Stack.Screen name="RecipeCreate" component={RecipeCreateRoute} />
            <Stack.Screen name="RecipeEdit" component={RecipeEditRoute} />
            <Stack.Screen name="FoodDetail" component={FoodDetailRoute} />
            <Stack.Screen name="CookingMode" component={CookingModeRoute} options={{ gestureEnabled: false }} />
        </>
    );
}
