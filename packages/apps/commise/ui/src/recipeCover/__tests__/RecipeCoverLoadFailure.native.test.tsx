import { cleanup, fireEvent, screen } from '@testing-library/react';
import { formatRgb } from 'culori';
import type { FC } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RecipeCover } from '../RecipeCover.native.js';
import { coverTintOf } from '../coverTint.js';
import { DesignSystemTheme } from '../../tamagui/DesignSystemTheme.native.js';
import { coverTint } from '../../tokens/covers.js';
import { renderWithTamagui, renderedRoot, resolvedColour } from '../../testing/tamaguiTesting.native.js';

/**
 * RecipeCover (native) — a photo that does not load. The shared `expo-image` stand-in draws through react-native-web,
 * which loads off the document, so this file stands in an image whose `onError` the document can fire.
 */
vi.mock('expo-image', () => ({
    Image: (({ source, onError }) => <img src={source.uri} onError={onError} alt="" />) as FC<{
        readonly source: { readonly uri: string };
        readonly onError?: () => void;
    }>,
}));

afterEach(cleanup);

const cover = (photoUrl: string) => (
    <RecipeCover recipeId="rec_42" title="Lemon tart" photoUrl={photoUrl} aspect="4:3" />
);

describe('RecipeCover (native) — a photo that does not load', () => {
    it('draws the tint and the letter of a recipe without a photo, and a new address draws a photo again', () => {
        const { container, rerender } = renderWithTamagui(cover('https://img.example/gone.jpg'), 'light');

        fireEvent.error(container.querySelector('img') as HTMLImageElement);

        expect(container.querySelector('img')).toBeNull();
        expect(screen.getByText('L')).toBeTruthy();
        expect(resolvedColour(renderedRoot(container) as HTMLElement, 'backgroundColor')).toBe(
            formatRgb(coverTint[coverTintOf('rec_42')]),
        );

        rerender(
            <DesignSystemTheme scheme="light" textScale={1}>
                {cover('https://img.example/new.jpg')}
            </DesignSystemTheme>,
        );

        expect(container.querySelector('img')?.getAttribute('src')).toBe('https://img.example/new.jpg');
    });
});
