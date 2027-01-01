/**
 * What the three timer tiers draw their words and glyph in on native, and how high `mdSnug` is there.
 *
 * Mutation lens: exchange two of the inks, and a row fails.
 */
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-native', async (importOriginal) => {
    const { withSystemScheme } = await import('../../testing/systemColorScheme.js');

    return withSystemScheme(await importOriginal<typeof import('react-native')>());
});

import { rgb, systemScheme } from '../../testing/systemColorScheme.js';
import { render, resolvedColour } from '../../testing/tamaguiTesting.native.js';
import { themeFor } from '../../theme/themeFor.js';
import { Button } from '../Button.native.js';
import { visualHeightOf } from '../visualHeight.native.js';

afterEach(() => {
    cleanup();
    systemScheme.current = null;
});

describe.each(['light', 'dark'] as const)('the inks of the timer tiers (%s)', (scheme) => {
    it.each([
        ['actionSoft', 'onActionSoft'],
        ['onRinging', 'onRingingFill'],
        ['ringingButton', 'onRinging'],
    ] as const)('%s writes and draws in %s', (variant, ink) => {
        systemScheme.current = scheme;
        render(
            <Button variant={variant} size="mdSnug" icon="x">
                Stop
            </Button>,
        );
        const colour = themeFor(scheme).colors[ink];
        const button = screen.getByRole('button', { name: 'Stop' });

        expect(resolvedColour(screen.getByText('Stop'), 'color')).toBe(rgb(colour));
        expect(button.querySelector('[data-icon-name="x"]')?.getAttribute('data-icon-color')).toBe(colour);
    });
});

describe('visualHeightOf mdSnug', () => {
    it.each([
        [1, 48],
        [2, 64],
    ])('at a text scale of %s is %i', (scale, height) => {
        expect(visualHeightOf('mdSnug', scale)).toBe(height);
    });
});
