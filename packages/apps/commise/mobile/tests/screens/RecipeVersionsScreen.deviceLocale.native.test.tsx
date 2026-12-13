/**
 * The phone reads the person's region (ADR-0107, U12 S4). The screen runs under the real mobile `LocaleProvider` with
 * `expo-localization` reporting a first locale. The fixture instant `2026-04-01T09:00:00Z` prints `Apr 1, 2026, 9:00 AM`
 * in en-US and `1 Apr 2026, 09:00` in en-GB. A phone in Britain prints the UK date, a phone with no locale or no region
 * prints the US date and never throws. This replaces the pin that a British phone still printed the US date.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';

import { renderWithRecipeClient } from '@commise/test-utils';
import { SnackbarHost } from '@commise/ui/snackbar';
import { createFakeRecipeServiceClient } from '@kitchensink/recipe-service-client/testing';

import { LocaleProvider } from '../../src/i18n/LocaleProvider';
import { RecipeVersionsScreen } from '../../src/screens/RecipeVersionsScreen.js';
import { makeRecipeDetail, makeRecipeVersion } from '../__fixtures__/recipes.js';

const deviceLocales = vi.hoisted(() => ({ current: [] as { languageTag: string; regionCode: string | null }[] }));

vi.mock('expo-localization', () => ({ useLocales: () => deviceLocales.current }));

afterEach(cleanup);

async function renderVersions(): Promise<void> {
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
}

describe('RecipeVersionsScreen by the phone region', () => {
    it('prints the UK date on a phone in Britain', async () => {
        deviceLocales.current = [{ languageTag: 'en-GB', regionCode: 'GB' }];
        await renderVersions();

        expect(screen.getByText(/1 Apr 2026, 09:00/u)).toBeTruthy();
        expect(screen.getByText(/2 Apr 2026, 10:00/u)).toBeTruthy();
        expect(screen.queryByText(/Apr 1, 2026/u)).toBeNull();
    });

    it('prints the US date on a phone in the US', async () => {
        deviceLocales.current = [{ languageTag: 'en-US', regionCode: 'US' }];
        await renderVersions();

        expect(screen.getByText(/Apr 1, 2026, 9:00.AM/u)).toBeTruthy();
        expect(screen.queryByText(/\d Apr 2026/u)).toBeNull();
    });

    it.each([
        ['an empty locale list', []],
        ['a first locale with no region', [{ languageTag: 'en', regionCode: null }]],
    ])('prints the US date, and does not throw, for %s', async (_name, locales) => {
        deviceLocales.current = locales;
        await renderVersions();

        expect(screen.getByText(/Apr 1, 2026, 9:00.AM/u)).toBeTruthy();
    });
});
