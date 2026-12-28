/**
 * DataSourcesStates (web) — one leaf for each state of the read, shared by the cook's page and the public page
 * (003A-DATASOURCES2). It reads for itself, so each row drives the client.
 */
import { guardedFoodClient, renderWithFoodClient } from '@commise/test-utils';
import { NotFoundError } from '@kitchensink/food-service-client';
import { onlineManager } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeDataSource } from '../__fixtures__/makeDataSource.js';
import { DataSourcesStates } from '../DataSourcesStates.js';

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    onlineManager.setOnline(true);
});

describe('DataSourcesStates (web)', () => {
    it('says it is loading', () => {
        const client = guardedFoodClient();

        vi.spyOn(client, 'listSources').mockReturnValue(new Promise(() => undefined));
        renderWithFoodClient(<DataSourcesStates />, client);

        expect(screen.getByText('Loading data sources…')).toBeTruthy();
    });

    it('says the reader is offline, with no Try again', () => {
        const client = guardedFoodClient();

        onlineManager.setOnline(false);
        renderWithFoodClient(<DataSourcesStates />, client);

        expect(screen.getByText('Waiting for a connection. This loads on its own.')).toBeTruthy();
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('announces a failure, and Try again reads again', async () => {
        const client = guardedFoodClient();
        const listSources = vi.spyOn(client, 'listSources').mockRejectedValueOnce(new NotFoundError('sources'));

        renderWithFoodClient(<DataSourcesStates />, client);
        await screen.findByRole('alert');

        listSources.mockResolvedValueOnce({ sources: [makeDataSource()] });
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

        await waitFor(() => {
            expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1);
        });
    });
});
