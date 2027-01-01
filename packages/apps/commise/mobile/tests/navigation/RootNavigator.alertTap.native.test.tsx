/** The navigator listens to the alert taps once its container is ready: remove the call and a tap opens nothing. */
import { renderWithProviders } from '@commise/test-utils';
import { cleanup, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const tapHook = vi.hoisted(() => vi.fn());

vi.mock('@sentry/react-native', () => ({ captureException: vi.fn() }));
vi.mock('@clerk/expo', () => ({ useAuth: () => ({ userId: 'user_1' }) }));
vi.mock('../../src/navigation/useTimerAlertTap.js', () => ({ useTimerAlertTap: tapHook }));
vi.mock('../../src/navigation/TabsNavigator.js', () => ({ TabsNavigator: () => null }));
vi.mock('../../src/navigation/tasks.js', () => ({ taskScreens: () => null }));

const { RootNavigator } = await import('../../src/navigation/RootNavigator.js');

afterEach(cleanup);

describe('RootNavigator', () => {
    it('listens to the alert taps only once it can move', async () => {
        renderWithProviders(<RootNavigator />);

        await waitFor(() => {
            expect(tapHook).toHaveBeenLastCalledWith(true);
        });
        expect(tapHook.mock.calls[0]).toEqual([false]);
    });
});
