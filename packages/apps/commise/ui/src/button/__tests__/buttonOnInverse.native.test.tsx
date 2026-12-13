/**
 * A native Button that paints its own fill is a surface of that tone for everything inside it (staff decision 12, designer
 * D123). `secondary` and `destructiveInline` paint `paper`, so on an inverse surface (the cooking alarm) their label,
 * glyph and press wash read the paper tone, as the web leaf's `bg-paper text-ink` does from one scope. `ghost` and `quiet`
 * paint no fill and keep the container's tone.
 *
 * `Pressable` is stood in for by one that renders its `pressed` branch (`ButtonPress.native.test`), and the rest is the
 * real Button.
 */
import { cleanup, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const press = vi.hoisted(() => ({ pressed: false }));

vi.mock('react-native', async (importOriginal) => {
    const { pressedPressable } = await import('../../testing/pressedPressable.js');
    const actual = await importOriginal<typeof import('react-native')>();

    return { ...actual, Pressable: pressedPressable(actual, () => press.pressed) };
});

import { pillOf } from '../../testing/buttonPill.js';
import { render, resolvedColour } from '../../testing/tamaguiTesting.native.js';
import { themeFor } from '../../theme/themeFor.js';
import { role } from '../../tokens/colors.js';
import { ratio as contrastRatio } from '../../tokens/__tests__/utils/contrast.js';
import { ToneScope } from '../../surfaceTone/ToneScope.native.js';
import { Button } from '../Button.native.js';

afterEach(() => {
    cleanup();
    press.pressed = false;
});

const light = themeFor('light');

/** `#RRGGBB` to the `rgb(r, g, b)` spelling jsdom normalises colours to. */
function rgb(hex: string): string {
    const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));

    return `rgb(${r}, ${g}, ${b})`;
}

const onInverse = (button: ReactElement): ReactElement => <ToneScope tone="inverse">{button}</ToneScope>;

describe('Button (native) on an inverse surface', () => {
    it('reads a secondary pill as paper with page ink: the label is not the fill and holds 4.5:1', () => {
        render(onInverse(<Button variant="secondary">Add five</Button>));

        const pill = getComputedStyle(pillOf(screen.getByRole('button', { name: 'Add five' })));

        expect(pill.backgroundColor).toBe(rgb(role.paper));
        expect(resolvedColour(screen.getByText('Add five'), 'color')).toBe(rgb(role.ink));
        expect(contrastRatio(role.ink, role.paper)).toBeGreaterThanOrEqual(4.5);
    });

    it('reads an inline destructive pill as paper with its danger ink', () => {
        render(
            onInverse(
                <Button variant="destructive" icon="trash">
                    Delete
                </Button>,
            ),
        );

        expect(resolvedColour(screen.getByText('Delete'), 'color')).toBe(rgb(role.dangerText));
    });

    it('presses a secondary pill with the paper wash, not the inverse one', () => {
        press.pressed = true;
        render(onInverse(<Button variant="secondary">Add five</Button>));

        const pill = getComputedStyle(pillOf(screen.getByRole('button', { name: 'Add five' })));

        expect(pill.backgroundColor).toBe(rgb(light.press.paper));
        expect(pill.backgroundColor).not.toBe(rgb(light.press.inverse));
    });

    it.each(['quiet', 'ghost'] as const)('keeps a %s label on the surface it sits on', (variant) => {
        render(onInverse(<Button variant={variant}>Skip</Button>));

        const label = resolvedColour(screen.getByText('Skip'), 'color');

        expect(label).not.toBe(rgb(role.ink));
        if (variant === 'quiet') {
            expect(label).toBe(rgb(role.inverseInk));
        }
    });
});
