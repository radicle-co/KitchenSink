/**
 * A pin on today's phone output, temporary: the phone is not yet wired to the person's region (ADR-0107), so a British
 * phone still prints the en-US date. The screen runs under the real mobile `LocaleProvider` with `expo-localization`
 * reporting `en-GB`. The fixture instant `2026-04-01T09:00:00Z` prints `Apr 1, 2026, 9:00 AM` in en-US and
 * `1 Apr 2026, 09:00` in en-GB. When the phone resolves the person's region (U12 S4, T007), this test flips to expect
 * the UK date, under a TEST-CHANGE record.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';

import { renderWithRecipeClient } from '@commise/test-utils';
import { SnackbarHost } from '@commise/ui/snackbar';
import { createFakeRecipeServiceClient } from '@kitchensink/recipe-service-client/testing';

import { LocaleProvider } from '../../src/i18n/LocaleProvider';
import { RecipeVersionsScreen } from '../../src/screens/RecipeVersionsScreen.js';
import { makeRecipeDetail, makeRecipeVersion } from '../__fixtures__/recipes.js';

vi.mock('expo-localization', () => ({ useLocales: () => [{ languageTag: 'en-GB' }] }));

afterEach(cleanup);

describe('RecipeVersionsScreen on a British device', () => {
    it('still prints the US medium date on a British device, until the phone reads the region', async () => {
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listRecipeVersions').mockResolvedValue([
            makeRecipeVersion({ id: 'ver_1', versionNumber: 1 }),
            makeRecipeVersion({ id: 'ver_2', versionNumber: 2, createdAt: '2026-04-02T10:00:00.000Z' }),
        ]);
        vi.spyOn(client, 'getRecipeById').mockResolvedValue(makeRecipeDetail({ currentVersion: 2 }));

        renderWithRecipeClient(
            <SnackbarHost>
                <LocaleProvider>
                    <RecipeVersionsScreen recipeId="rec_1" onBack={vi.fn()} />
                </LocaleProvider>
            </SnackbarHost>,
            client,
        );
        await screen.findByText('Current version');

        expect(screen.getByText(/Apr 1, 2026, 9:00.AM/u)).toBeTruthy();
        expect(screen.getByText(/Apr 2, 2026, 10:00.AM/u)).toBeTruthy();
        expect(screen.queryByText(/[0-9] Apr 2026/u)).toBeNull();
    });
});
