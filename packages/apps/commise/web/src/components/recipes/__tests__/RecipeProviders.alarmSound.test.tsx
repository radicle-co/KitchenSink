// @vitest-environment jsdom
/**
 * The web composition root hands the cooking timers the REAL alarm sound, built once from the base-pathed file URL.
 * `TimerProvider` requires a `sound`, so a root that forgot it would not compile, but one that passed the silent
 * default would. Mutation lens: `NULL_ALARM_SOUND` as the prop, a second `createAlarmSound` per render, and an
 * unprefixed URL (a PR preview serves the app under a path prefix) and a missing failure reporter each fail a row here.
 */
import { cleanup, render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { reportErrorToSentry } from '@/lib/sentryErrorReporter';

const { useAuthMock, seen, created } = vi.hoisted(() => ({
    useAuthMock: vi.fn(),
    seen: [] as { readonly sound: unknown }[],
    created: [] as { readonly src: string; readonly sound: unknown; readonly onFailure: unknown }[],
}));

vi.mock('@clerk/nextjs', () => ({ useAuth: useAuthMock, useClerk: () => ({ session: null }) }));
vi.mock('@/lib/basePath', () => ({ withBasePath: (path: string) => `/pr-9${path}` }));
vi.mock('@commise/features-cooking/web', async (importOriginal) => {
    const original = await importOriginal<typeof import('@commise/features-cooking/web')>();

    return {
        ...original,
        createAlarmSound: (src: string, onFailure: Parameters<typeof original.createAlarmSound>[1]) => {
            const sound = original.createAlarmSound(src, onFailure);

            created.push({ src, sound, onFailure });

            return sound;
        },
        TimerProvider: (props: Parameters<typeof original.TimerProvider>[0]): ReactElement => {
            seen.push({ sound: props.sound });

            return <original.TimerProvider {...props} />;
        },
    };
});

const { RecipeProviders } = await import('../RecipeProviders.js');

afterEach(cleanup);

describe('RecipeProviders alarm sound', () => {
    it('builds one sound from the base-pathed file and gives that same one to the timers, across re-renders', () => {
        useAuthMock.mockReturnValue({ getToken: vi.fn(), userId: 'user_1' });

        const view = render(<RecipeProviders>{null}</RecipeProviders>);

        view.rerender(<RecipeProviders>{null}</RecipeProviders>);

        expect(created).toHaveLength(1);
        expect(created[0]?.src).toBe('/pr-9/sounds/cookingAlarm.wav');
        expect(created[0]?.onFailure).toBe(reportErrorToSentry);
        expect(seen.length).toBeGreaterThan(1);
        expect(seen.every((props) => props.sound === created[0]?.sound)).toBe(true);
    });
});
