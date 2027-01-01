/**
 * The mobile composition root connects the phone's one alert reconciler to the session, with a recipe lookup that reads
 * the query cache only. Mutation lens: a second reconciler, a lookup that reads the network, and a wrong query key each
 * fail the row.
 */
import { recipeServiceKeys } from '@kitchensink/recipe-service-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { render } from '@commise/ui/testing/tamagui';
import type { TimerAlerts as RealTimerAlerts } from '@commise/features-cooking/mobile';

type Props = Parameters<typeof RealTimerAlerts>[0];

const seen = vi.hoisted(() => vi.fn<(props: Props) => void>());

vi.mock('@clerk/expo', () => ({
    useAuth: () => ({ getToken: vi.fn().mockResolvedValue('tok'), userId: 'user_abc' }),
    useClerk: () => ({ session: null }),
}));
vi.mock('../../src/observability/sentryErrorReporter.js', () => ({ reportErrorToSentry: vi.fn() }));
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
        TimerAlerts: (props: Props): ReactElement => {
            seen(props);

            return <original.TimerAlerts {...props} />;
        },
    };
});

const { RecipeServiceGate } = await import('../../src/providers/RecipeServiceGate.js');
const { nativeTimerAlerts } = await import('../../src/notifications/timerAlerts.js');

afterEach(cleanup);

describe('RecipeServiceGate timer alerts', () => {
    it('connects the one reconciler, and looks a recipe up in the query cache only', () => {
        const queryClient = new QueryClient();
        const recipe = { id: 'rec_1', title: 'Curry', steps: [] };
        queryClient.setQueryData([...recipeServiceKeys.recipe('rec_1')], recipe);

        render(
            <QueryClientProvider client={queryClient}>
                <RecipeServiceGate>{null}</RecipeServiceGate>
            </QueryClientProvider>,
        );

        const props: Props | undefined = seen.mock.calls.at(-1)?.[0];

        expect(props?.alerts).toBe(nativeTimerAlerts);
        expect(props?.recipeOf('rec_1')).toEqual(recipe);
        expect(props?.recipeOf('rec_unknown')).toBeUndefined();
    });
});
