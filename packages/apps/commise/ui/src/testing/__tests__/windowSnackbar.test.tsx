/**
 * `snackbarRegionOf` counts the `status` elements beside the snackbar region, not the ones deeper in the window.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { snackbarRegionOf } from '../windowSnackbar.js';

afterEach(cleanup);

describe('snackbarRegionOf', () => {
    it('takes a window that holds its own status in its body', () => {
        render(
            <div role="dialog">
                <div>
                    <span role="status">loading</span>
                </div>
                <div role="status">slot</div>
                <div role="status">snackbar</div>
            </div>,
        );

        expect(snackbarRegionOf(screen.getByRole('dialog')).textContent).toBe('snackbar');
    });

    it('refuses a window where something follows the snackbar region', () => {
        render(
            <div role="dialog">
                <div role="status">slot</div>
                <div role="status">snackbar</div>
                <div>after</div>
            </div>,
        );

        expect(() => snackbarRegionOf(screen.getByRole('dialog'))).toThrow('last element child');
    });

    it('refuses a second slot beside the snackbar region', () => {
        render(
            <div role="dialog">
                <div role="status">slot</div>
                <div role="status">slot</div>
                <div role="status">snackbar</div>
            </div>,
        );

        expect(() => snackbarRegionOf(screen.getByRole('dialog'))).toThrow('found 3 status elements');
    });

    it('refuses two sibling statuses in the body of a window with no outlet', () => {
        render(
            <div role="dialog">
                <div>
                    <div role="status">one</div>
                    <div role="status">two</div>
                </div>
            </div>,
        );

        expect(() => snackbarRegionOf(screen.getByRole('dialog'))).toThrow('a child of its window');
    });
});
