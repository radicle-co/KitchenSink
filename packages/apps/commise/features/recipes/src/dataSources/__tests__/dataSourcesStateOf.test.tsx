// @vitest-environment jsdom
/**
 * dataSourcesStateOf (web) — the elements for each state of the read, shared by the cook's page and the public page
 * (003A-DATASOURCES2). The state is given directly: the read and Try again's effect on it are held by
 * `DataSourcesScreen.test.tsx`.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeDataSource } from '../__fixtures__/makeDataSource.js';
import { dataSourcesStateOf } from '../dataSourcesStateOf.js';
import type { DataSourcesPageView } from '../dataSourcesView.js';

afterEach(cleanup);

const draw = (view: DataSourcesPageView, onRetry: () => void = vi.fn()): void => {
    render(<>{dataSourcesStateOf({ view, failures: 1, onRetry })}</>);
};

describe('dataSourcesStateOf (web)', () => {
    it('says it is loading', () => {
        draw({ kind: 'loading' });

        expect(screen.getByText('Loading data sources…')).toBeTruthy();
    });

    it('says the reader is offline, with no Try again', () => {
        draw({ kind: 'offline' });

        expect(screen.getByText('Waiting for a connection. This loads on its own.')).toBeTruthy();
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('announces a failure, and Try again asks to read again', () => {
        const onRetry = vi.fn();

        draw({ kind: 'error', retrying: false }, onRetry);
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

        expect(screen.getByRole('alert')).toBeTruthy();
        expect(onRetry).toHaveBeenCalledOnce();
    });

    it('lists the sources once loaded', () => {
        draw({ kind: 'loaded', sources: [makeDataSource()] });

        expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1);
    });
});
