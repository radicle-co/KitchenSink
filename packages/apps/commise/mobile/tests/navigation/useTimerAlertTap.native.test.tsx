/**
 * A tap on a timer's alert, over the real task routes, a real navigator and the real kept store; the screens are stubs
 * that keep only what a route gives them. The stack rows are decisions/0233. Mutation lens: a `tapped` sent before the
 * record is ready, a second cooking screen or editor, an editor closed with no question, and a move for a timer the record does not hold
 * each fail a row.
 */
import { TimerAlertsContext } from '@commise/features-cooking/mobile';
import { CommonActions, NavigationContainer, StackActions } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SnackbarHost } from '@commise/ui/snackbar';
import { render } from '@commise/ui/testing/tamagui';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { useState, type ContextType, type JSX, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RootStackParamList } from '../../src/navigation/routes.js';

const { storage, taps, asked, reads, draft } = vi.hoisted(() => ({
    draft: { newHasPhoto: false },
    reads: { held: Promise.resolve() },
    asked: vi.fn<(proceed: () => void) => void>(),
    storage: new Map<string, string>(),
    taps: new Set<(alert: { id: string; run: number }) => void>(),
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: async (key: string) => {
            await reads.held;

            return storage.get(key) ?? null;
        },
        setItem: (key: string, value: string) => {
            storage.set(key, value);

            return Promise.resolve();
        },
        removeItem: (key: string) => {
            storage.delete(key);

            return Promise.resolve();
        },
        getAllKeys: () => Promise.resolve([...storage.keys()]),
    },
}));
vi.mock('../../src/observability/sentryErrorReporter.js', () => ({ reportErrorToSentry: vi.fn() }));
vi.mock('../../src/screens/RecipeEditorScreen.js', () => ({
    RecipeEditorScreen: ({
        recipeId,
        renderLeaveGuard,
    }: {
        readonly recipeId?: string;
        readonly renderLeaveGuard: (guard: { when: boolean; onBlocked: (proceed: () => void) => void }) => ReactNode;
    }) => (
        <>
            <input aria-label={`editor ${recipeId ?? ''}`} defaultValue="" />
            {renderLeaveGuard({
                when: recipeId === 'rec_photo' || (recipeId === undefined && draft.newHasPhoto),
                onBlocked: asked,
            })}
        </>
    ),
}));
vi.mock('@commise/features-recipes/food-page/mobile', () => ({ FoodDetailScreen: () => null }));
vi.mock('../../src/screens/CookingModeScreen.js', () => ({
    CookingModeScreen: (props: {
        readonly recipeId: string;
        readonly onEdit: () => void;
        readonly onHome: () => void;
    }) => (
        <>
            <button onClick={props.onEdit}>Edit {props.recipeId}</button>
            <button onClick={props.onHome}>Home {props.recipeId}</button>
        </>
    ),
}));
vi.mock('../../src/notifications/timerAlerts.js', () => ({
    nativeAlertPhone: {
        onTap: (listener: (alert: { id: string; run: number }) => void) => {
            taps.add(listener);

            return () => taps.delete(listener);
        },
    },
}));

const { navigationRef } = await import('../../src/navigation/navigationRef.js');
const { useTimerAlertTap } = await import('../../src/navigation/useTimerAlertTap.js');
const { taskScreens } = await import('../../src/navigation/tasks.js');
const { nativeKeptSessionStore } = await import('../../src/storage/keptSessionStore.js');

const TIMER = '01890a5d-ac96-774b-8cb9-b22e1d4a0001';
const Stack = createNativeStackNavigator<RootStackParamList>();
/** The app's real shape: a navigator inside `Tabs`, which has the focus when a tab's page is in front. */
const Inner = createNativeStackNavigator();
const Blank = (): null => null;
const Tabs = (): JSX.Element => (
    <Inner.Navigator>
        <Inner.Screen name="home" component={Blank} />
        <Inner.Screen name="RecipeDetail" component={Blank} />
    </Inner.Navigator>
);
const tapped = vi.fn();
const alerts: NonNullable<ContextType<typeof TimerAlertsContext>> = {
    connect: () => () => undefined,
    getSnapshot: () => 'on',
    subscribe: () => () => undefined,
    press: () => Promise.resolve(),
    tapped,
};

function Navigator(): JSX.Element {
    const [ready, setReady] = useState(false);

    useTimerAlertTap(ready);

    return (
        <NavigationContainer
            ref={navigationRef}
            onReady={() => {
                setReady(true);
            }}
        >
            <Stack.Navigator>
                <Stack.Screen name="Tabs" component={Tabs} />
                {taskScreens(Stack)}
            </Stack.Navigator>
        </NavigationContainer>
    );
}

const mount = () =>
    render(
        <TimerAlertsContext value={alerts}>
            <SnackbarHost>
                <Navigator />
            </SnackbarHost>
        </TimerAlertsContext>,
    );

const routes = () => (navigationRef.getRootState()?.routes ?? []).map(({ name, params }) => ({ name, params }));

const tap = async (id = TIMER) => {
    await act(() => {
        taps.forEach((listener) => {
            listener({ id, run: 1 });
        });

        return Promise.resolve();
    });
};

async function startTimer(recipeId = 'rec_1'): Promise<void> {
    await nativeKeptSessionStore.scope('user_1');
    await nativeKeptSessionStore.dispatch({
        type: 'timer',
        command: {
            kind: 'start',
            id: TIMER,
            recipeId,
            stepIndex: 2,
            stepDigest: 's1:0000000b',
            label: undefined,
            origin: { kind: 'added' },
            durationMs: 60_000,
            limit: 10,
            nowMs: Date.now(),
        },
        undo: [],
    });
}

beforeEach(async () => {
    storage.clear();
    reads.held = Promise.resolve();
    await nativeKeptSessionStore.scope(null);
    tapped.mockClear();
    asked.mockReset();
    draft.newHasPhoto = false;
});

afterEach(cleanup);

describe('useTimerAlertTap', () => {
    it('says the timer was heard, and opens its recipe at its step over the editor, once', async () => {
        await startTimer();
        mount();
        await waitFor(() => {
            expect(taps.size).toBe(1);
        });
        act(() => {
            navigationRef.navigate('CookingMode', { recipeId: 'rec_2' });
        });
        act(() => {
            navigationRef.navigate('RecipeEdit', { recipeId: 'rec_2' });
        });

        await tap();

        await waitFor(() => {
            expect(routes()).toEqual([
                { name: 'Tabs', params: undefined },
                { name: 'RecipeEdit', params: { recipeId: 'rec_2' } },
                { name: 'CookingMode', params: { recipeId: 'rec_1' } },
            ]);
        });
        expect(tapped).toHaveBeenCalledWith(TIMER, 1);
        const snapshot = nativeKeptSessionStore.getSnapshot();
        expect(snapshot.status === 'ready' && snapshot.doc.entries['rec_1']).toMatchObject({ step: { index: 2 } });
    });

    it('waits for the record before it says the timer was heard', async () => {
        await startTimer();
        const kept = new Map(storage);
        await nativeKeptSessionStore.scope(null);
        kept.forEach((value, key) => {
            storage.set(key, value);
        });
        // The record is held in `loading`: the storage does not answer yet.
        let release = (): void => undefined;
        reads.held = new Promise((resolve) => (release = resolve));
        const ready = nativeKeptSessionStore.scope('user_1');
        mount();
        await waitFor(() => {
            expect(taps.size).toBe(1);
        });

        await tap();

        expect(tapped).not.toHaveBeenCalled();

        await act(async () => {
            release();
            await ready;
        });

        await waitFor(() => {
            expect(routes().at(-1)).toEqual({ name: 'CookingMode', params: { recipeId: 'rec_1' } });
        });
        expect(tapped).toHaveBeenCalledWith(TIMER, 1);
    });

    const names = () => routes().map(({ name }) => name);

    it('keeps the one editor of that recipe, with its text, and Edit goes back to it', async () => {
        await startTimer();
        mount();
        await waitFor(() => {
            expect(taps.size).toBe(1);
        });
        act(() => {
            navigationRef.navigate('RecipeEdit', { recipeId: 'rec_1' });
        });
        fireEvent.change(screen.getByRole('textbox', { name: 'editor rec_1' }), { target: { value: 'More salt' } });
        await tap();
        await waitFor(() => {
            expect(names()).toEqual(['Tabs', 'RecipeEdit', 'CookingMode']);
        });

        fireEvent.click(screen.getByRole('button', { name: 'Edit rec_1' }));

        await waitFor(() => {
            expect(names()).toEqual(['Tabs', 'RecipeEdit']);
        });
        expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'editor rec_1' }).value).toBe('More salt');
    });

    it('opens its own editor for Edit when the editor under it is another recipe', async () => {
        await startTimer();
        mount();
        await waitFor(() => {
            expect(taps.size).toBe(1);
        });
        act(() => {
            navigationRef.navigate('RecipeEdit', { recipeId: 'rec_2' });
        });
        await tap();
        await waitFor(() => {
            expect(names()).toEqual(['Tabs', 'RecipeEdit', 'CookingMode']);
        });

        fireEvent.click(screen.getByRole('button', { name: 'Edit rec_1' }));

        await waitFor(() => {
            expect(routes().slice(1)).toEqual([
                { name: 'RecipeEdit', params: { recipeId: 'rec_2' } },
                { name: 'RecipeEdit', params: { recipeId: 'rec_1' } },
            ]);
        });
    });

    it.each(['stays', 'leaves'] as const)(
        'takes cooking mode off before a covered editor asks about its photos when Home closes it, and the cook %s',
        async (choice) => {
            await startTimer();
            mount();
            await waitFor(() => {
                expect(taps.size).toBe(1);
            });
            act(() => {
                navigationRef.navigate('RecipeEdit', { recipeId: 'rec_photo' });
            });
            await tap();
            await waitFor(() => {
                expect(names()).toEqual(['Tabs', 'RecipeEdit', 'CookingMode']);
            });
            let seenWhenAsked: string[] = [];
            asked.mockImplementation(() => {
                seenWhenAsked = names();
            });

            fireEvent.click(screen.getByRole('button', { name: 'Home rec_1' }));

            await waitFor(() => {
                expect(asked).toHaveBeenCalledTimes(1);
            });
            expect(seenWhenAsked).toEqual(['Tabs', 'RecipeEdit']);

            if (choice === 'leaves') {
                const [proceed] = asked.mock.calls[0];
                act(() => {
                    proceed();
                });
            }

            expect(names()).toEqual(choice === 'leaves' ? ['Tabs'] : ['Tabs', 'RecipeEdit']);
        },
    );

    it('opens cooking mode over a page of a tab', async () => {
        await startTimer();
        mount();
        await waitFor(() => {
            expect(taps.size).toBe(1);
        });
        act(() => {
            navigationRef.dispatch(CommonActions.navigate('RecipeDetail'));
        });

        await tap();

        await waitFor(() => {
            expect(names()).toEqual(['Tabs', 'CookingMode']);
        });
        // The cook's page is still the front one inside the tabs, for Exit.
        expect(navigationRef.getRootState()?.routes[0]?.state?.routes.at(-1)?.name).toBe('RecipeDetail');
    });

    const openFoodPage = (): void => {
        act(() => {
            navigationRef.navigate('FoodDetail', { foodId: 'food_1', from: 'editor' });
        });
    };

    it.each([
        {
            under: 'an editor of a new recipe',
            open: () => {
                draft.newHasPhoto = true;
                act(() => {
                    navigationRef.navigate('RecipeCreate');
                });
            },
            button: 'Home rec_1',
            seen: ['Tabs', 'RecipeCreate'],
        },
        {
            under: 'a food page over the editor',
            open: () => {
                act(() => {
                    navigationRef.navigate('RecipeEdit', { recipeId: 'rec_photo' });
                });
                openFoodPage();
            },
            button: 'Home rec_1',
            seen: ['Tabs', 'RecipeEdit'],
        },
        {
            under: 'a food page over two editors, and Edit goes to the lower one',
            open: () => {
                act(() => {
                    navigationRef.navigate('RecipeEdit', { recipeId: 'rec_1' });
                });
                act(() => {
                    navigationRef.dispatch(StackActions.push('RecipeEdit', { recipeId: 'rec_photo' }));
                });
                openFoodPage();
            },
            button: 'Edit rec_1',
            seen: ['Tabs', 'RecipeEdit', 'RecipeEdit'],
        },
    ])('asks on a screen that shows, with $under', async ({ open, button, seen }) => {
        await startTimer();
        mount();
        await waitFor(() => {
            expect(taps.size).toBe(1);
        });
        open();
        await tap();
        await waitFor(() => {
            expect(names().at(-1)).toBe('CookingMode');
        });
        let seenWhenAsked: string[] = [];
        asked.mockImplementation(() => {
            seenWhenAsked = names();
        });

        fireEvent.click(screen.getByRole('button', { name: button }));

        await waitFor(() => {
            expect(asked).toHaveBeenCalledTimes(1);
        });
        expect(seenWhenAsked).toEqual(seen);
    });

    it('asks the upper editor on a screen that shows when Edit goes back to the one under it', async () => {
        await startTimer();
        mount();
        await waitFor(() => {
            expect(taps.size).toBe(1);
        });
        act(() => {
            navigationRef.navigate('RecipeEdit', { recipeId: 'rec_1' });
        });
        act(() => {
            navigationRef.dispatch(StackActions.push('RecipeEdit', { recipeId: 'rec_photo' }));
        });
        await tap();
        await waitFor(() => {
            expect(names().at(-1)).toBe('CookingMode');
        });
        let seenWhenAsked: string[] = [];
        asked.mockImplementation(() => {
            seenWhenAsked = names();
        });

        fireEvent.click(screen.getByRole('button', { name: 'Edit rec_1' }));

        await waitFor(() => {
            expect(asked).toHaveBeenCalledTimes(1);
        });
        expect(seenWhenAsked).toEqual(['Tabs', 'RecipeEdit', 'RecipeEdit']);
    });

    it('takes no tap before the navigator can move: the phone hands the one that started the app over once', () => {
        const NotReady = (): null => {
            useTimerAlertTap(false);

            return null;
        };

        render(
            <TimerAlertsContext value={alerts}>
                <NotReady />
            </TimerAlertsContext>,
        );

        expect(taps.size).toBe(0);
    });

    it('leaves the app where it is for a timer the record does not hold', async () => {
        await startTimer();
        mount();
        await waitFor(() => {
            expect(taps.size).toBe(1);
        });

        await tap('01890a5d-ac96-774b-8cb9-b22e1d4a0009');

        await waitFor(() => {
            expect(tapped).toHaveBeenCalled();
        });
        expect(routes()).toEqual([{ name: 'Tabs', params: undefined }]);
    });
});
