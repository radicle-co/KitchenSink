/**
 * `componentFixes.md` §10c: a native Button that paints its own fill (`secondary` and `destructiveInline` paint `paper`)
 * takes its label and its press from that fill when the surface it sits on has another ink, which today is only the
 * inverse surface (the cooking alarm). The web leaf reads the same rule from `--cm-paper-press`. `ghost` and `quiet`
 * paint no fill and keep the surface's tone.
 *
 * Every colour below is the one the rendered Button resolves (label, resting fill, pressed fill), in both themes, so a
 * wrong paint fails here and not only a wrong token. `Pressable` is stood in for by one that renders its `pressed`
 * branch (`ButtonPress.native.test`); the rest is the real Button.
 */
import { cleanup, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const press = vi.hoisted(() => ({ pressed: false }));

vi.mock('react-native', async (importOriginal) => {
    const { withSystemScheme } = await import('../../testing/systemColorScheme.js');
    const { pressedPressable } = await import('../../testing/pressedPressable.js');
    const actual = withSystemScheme(await importOriginal<typeof import('react-native')>());

    return { ...actual, Pressable: pressedPressable(actual, () => press.pressed) };
});

import { pillOf } from '../../testing/buttonPill.js';
import { rgb, systemScheme } from '../../testing/systemColorScheme.js';
import { render, resolvedColour } from '../../testing/tamaguiTesting.native.js';
import { themeFor } from '../../theme/themeFor.js';
import { role, roleDark } from '../../tokens/colors.js';
import { ratio } from '../../tokens/__tests__/utils/contrast.js';
import { ToneScope } from '../../surfaceTone/ToneScope.native.js';
import { Button } from '../Button.native.js';

afterEach(() => {
    cleanup();
    press.pressed = false;
    systemScheme.current = null;
});

const SCHEMES = [
    ['light', role],
    ['dark', roleDark],
] as const;

const onInverse = (button: ReactElement): ReactElement => <ToneScope tone="inverse">{button}</ToneScope>;

/** The label colour, the resting fill and the pressed fill the Button resolves on the inverse surface. */
function resolvedOnInverse(
    scheme: 'light' | 'dark',
    button: ReactElement,
    name: string,
): { label: string; resting: string; pressed: string } {
    const read = (): { label: string; fill: string } => {
        systemScheme.current = scheme;
        render(onInverse(button));

        const out = {
            label: resolvedColour(screen.getByText(name), 'color'),
            fill: getComputedStyle(pillOf(screen.getByRole('button', { name }))).backgroundColor,
        };

        cleanup();

        return out;
    };

    const resting = read();

    press.pressed = true;
    const pressed = read();

    return { label: resting.label, resting: resting.fill, pressed: pressed.fill };
}

describe.each(SCHEMES)('Button (native) on an inverse surface, %s theme', (scheme, colours) => {
    const press_ = themeFor(scheme).press;

    it('reads a secondary pill as paper with page ink, and presses to the paper wash', () => {
        const seen = resolvedOnInverse(scheme, <Button variant="secondary">Add five</Button>, 'Add five');

        expect(seen.label).toBe(rgb(colours.ink));
        expect(seen.resting).toBe(rgb(colours.paper));
        expect(seen.pressed).toBe(rgb(press_.paper));
        expect(seen.pressed).not.toBe(rgb(press_.inverse));
    });

    it.each([
        [
            'secondary',
            <Button key="s" variant="secondary">
                Act
            </Button>,
        ],
        [
            'destructive',
            <Button key="d" variant="destructive" icon="trash">
                Act
            </Button>,
        ],
    ])('holds a %s label at 4.5:1 or more against its resting fill and its press (§10c)', (_variant, button) => {
        const seen = resolvedOnInverse(scheme, button, 'Act');

        expect(ratio(seen.label, seen.resting)).toBeGreaterThanOrEqual(4.5);
        expect(ratio(seen.label, seen.pressed)).toBeGreaterThanOrEqual(4.5);
    });

    it('presses an inline destructive pill to the paper wash, with its danger ink', () => {
        const seen = resolvedOnInverse(
            scheme,
            <Button variant="destructive" icon="trash">
                Delete
            </Button>,
            'Delete',
        );

        expect(seen.label).toBe(rgb(colours.dangerText));
        expect(seen.pressed).toBe(rgb(press_.paper));
    });

    it.each(['quiet', 'ghost'] as const)('keeps a %s label and press on the surface it sits on', (variant) => {
        render_(variant);

        const label = resolvedColour(screen.getByText('Skip'), 'color');

        expect(label).toBe(rgb(variant === 'quiet' ? colours.inverseInk : colours.actionText));
    });

    function render_(variant: 'quiet' | 'ghost'): void {
        systemScheme.current = scheme;
        render(onInverse(<Button variant={variant}>Skip</Button>));
    }
});
