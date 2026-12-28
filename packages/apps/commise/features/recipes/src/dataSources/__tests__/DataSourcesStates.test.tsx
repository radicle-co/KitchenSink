/**
 * DataSourcesStates (web) — one leaf for each state of the read, shared by the cook's page and the public page
 * (003A-DATASOURCES2).
 */
import { LocaleProvider } from '@commise/i18n/react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeDataSource } from '../__fixtures__/makeDataSource.js';
import { DataSourcesStates } from '../DataSourcesStates.js';
import type { DataSourcesStatesProps } from '../model.js';

afterEach(cleanup);

function renderStates(view: DataSourcesStatesProps['view'], onRetry = vi.fn()): void {
    render(
        <LocaleProvider locale="en-US">
            <DataSourcesStates view={view} failures={1} onRetry={onRetry} />
        </LocaleProvider>,
    );
}

describe('DataSourcesStates (web)', () => {
    it('says it is loading', () => {
        renderStates({ kind: 'loading' });

        expect(screen.getByText('Loading data sources…')).toBeTruthy();
    });

    it('says the cook is offline, with no Try again', () => {
        renderStates({ kind: 'offline' });

        expect(screen.getByText('Waiting for a connection. This loads on its own.')).toBeTruthy();
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('announces a failure, and Try again reads again', () => {
        const onRetry = vi.fn();

        renderStates({ kind: 'error', retrying: false }, onRetry);
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

        expect(screen.getByRole('alert')).toBeTruthy();
        expect(onRetry).toHaveBeenCalledOnce();
    });

    it('lists the sources once read', () => {
        renderStates({ kind: 'loaded', sources: [makeDataSource()] });

        expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1);
    });
});
