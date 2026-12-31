/**
 * The mobile composition root hands the cooking timers the REAL alarm sound, built once from the bundled file.
 * `TimerProvider` requires a `sound`, so a root that forgot it would not compile, but one that passed the silent
 * default would. Mutation lens: `NULL_ALARM_SOUND` as the prop, a second `createAlarmSound` per render, and a wrong
 * asset each fail a row here.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { render } from '@commise/ui/testing/tamagui';

import alarmFile from '../../assets/sounds/cookingAlarm.wav';

const { seen, created } = vi.hoisted(() => ({
    seen: [] as { readonly sound: unknown }[],
    created: [] as { readonly source: unknown; readonly sound: unknown; readonly onFailure: unknown }[],
}));

vi.mock('@clerk/expo', () => ({
    useAuth: () => ({ getToken: vi.fn().mockResolvedValue('tok'), userId: 'user_abc' }),
    useClerk: () => ({ session: null }),
}));
vi.mock('../../src/observability/sentryErrorReporter.js', () => ({ reportErrorToSentry: vi.fn() }));
import { reportErrorToSentry } from '../../src/observability/sentryErrorReporter.js';
vi.mock('../../src/config/env.js', () => ({
    env: {
        EXPO_PUBLIC_RECIPE_API_URL: 'https://recipe.test.invalid',
        EXPO_PUBLIC_FOOD_API_URL: 'https://food.test.invalid',
    },
}));
vi.mock('../../src/storage/outboxStore.js', async () => ({
    createNativeOutboxStore: (await vi.importActual<typeof import('@kitchensink/sync')>('@kitchensink/sync'))
        .createMemoryOutboxStore,
}));
vi.mock('@commise/features-cooking/mobile', async (importOriginal) => {
    const original = await importOriginal<typeof import('@commise/features-cooking/mobile')>();

    return {
        ...original,
        createAlarmSound: (
            source: Parameters<typeof original.createAlarmSound>[0],
            onFailure: Parameters<typeof original.createAlarmSound>[1],
        ) => {
            const sound = original.createAlarmSound(source, onFailure);

            created.push({ source, sound, onFailure });

            return sound;
        },
        TimerProvider: (props: Parameters<typeof original.TimerProvider>[0]): ReactElement => {
            seen.push({ sound: props.sound });

            return <original.TimerProvider {...props} />;
        },
    };
});

const { RecipeServiceGate } = await import('../../src/providers/RecipeServiceGate.js');

afterEach(cleanup);

const tree = (queryClient: QueryClient): ReactElement => (
    <QueryClientProvider client={queryClient}>
        <RecipeServiceGate>{null}</RecipeServiceGate>
    </QueryClientProvider>
);

describe('RecipeServiceGate alarm sound', () => {
    it('builds one sound from the bundled file and gives that same one to the timers, across re-renders', () => {
        const queryClient = new QueryClient();
        const view = render(tree(queryClient));

        view.rerender(tree(queryClient));

        expect(created).toHaveLength(1);
        expect(created[0]?.source).toBe(alarmFile);
        expect(created[0]?.onFailure).toBe(reportErrorToSentry);
        expect(seen.length).toBeGreaterThan(1);
        expect(seen.every((props) => props.sound === created[0]?.sound)).toBe(true);
    });
});
