/**
 * Invariants for {@link buttonSurfaceClass} — the single authoritative web class recipe for the design-system Button
 * surface, which a control that cannot be a `<button>` (a navigation link, a Radix slot) wears verbatim.
 *
 * ⚠️ REWRITTEN in slice 2 of the UI overhaul (`docs/design/uiOverhaul/buildSpec.md` §1.4, §1.6, §1.10). The pins this
 * file used to hold — secondary as the mockups' CORAL-outlined glass, coral on hover, slate label — were overruled by
 * the owner ("Coral leaves every control", `ownerDecisions.md`). Secondary is now neutral (`paper`, a `lineControl`
 * edge, an `ink` label), there is a `ghost` tier, three sizes, a filled destructive surface that only a confirm dialog
 * asks for, the `focusRing` role and a 40% disabled state. What survived: the 44 px touch floor that only a fine pointer
 * resets (E2 I12), and the radius at HALF the height rather than a full pill (E2 I2, kept against spec §1.6 by
 * `docs/architecture/uiOverhaulBlueprint.md`, "Changes to the build spec" 3).
 *
 * Colours are read OUT of the class string and resolved through the tokens, then measured, so a re-themed token moves
 * the ratio and a repointed utility moves the lookup: neither can pass by spelling alone.
 */
import { wcagContrast } from 'culori';
import { describe, expect, it } from 'vitest';

import { FOCUS_RING_CLASS } from '../../focusRing/focusRingClass.js';
import type { SurfaceTone } from '../../surfaceTone/surfaceTone.js';
import { PRESS_FILL_CLASS, surfaceToneClass } from '../../surfaceTone/surfaceToneClass.js';
import { palette, role, roleDark } from '../../tokens/colors.js';
import { kebab } from '../../tokens/emit.js';
import { webTypeRoles } from '../../tokens/typography.js';
import { BUSY_CONTROL_CLASS } from '../busyControlProps.js';
import type { ButtonSize } from '../props.js';
import {
    GHOST_EDGE_CLASS,
    buttonGlyphClass,
    buttonSquareClass,
    buttonSurfaceClass,
    buttonToggleSurfaceClass,
} from '../surfaceClass.js';

/** Every colour a utility can name: the palette, and the roles under their emitted kebab names (`ink-muted`). */
const COLOURS: Readonly<Record<string, string>> = {
    ...palette,
    ...Object.fromEntries(Object.entries(role).map(([name, value]) => [kebab(name), value])),
};

/** WCAG 2.x: 4.5:1 for text (SC 1.4.3), 3:1 for a UI component boundary such as a focus ring (SC 1.4.11). */
const AA_TEXT = 4.5;
const AA_UI_COMPONENT = 3;

/** Every surface the five tiers and two destructive tones produce, at the default size. */
const SURFACES: readonly { readonly name: string; readonly className: string }[] = [
    { name: 'primary', className: buttonSurfaceClass('primary') },
    { name: 'secondary', className: buttonSurfaceClass('secondary') },
    { name: 'ghost', className: buttonSurfaceClass('ghost') },
    { name: 'quiet', className: buttonSurfaceClass('quiet') },
    { name: 'destructive inline', className: buttonSurfaceClass('destructive') },
    { name: 'destructive confirm', className: buttonSurfaceClass('destructive', { tone: 'confirm' }) },
];

const SIZES: readonly ButtonSize[] = ['lg', 'md', 'sm'];

/** The tokens of a class string. */
const tokensOf = (className: string): readonly string[] => className.split(/\s+/u);

/**
 * The colour a utility of one kind paints at rest (no variant prefix), resolved through the tokens.
 *
 * @throws Error unless exactly one such utility names a known colour.
 */
function restingColour(className: string, kind: 'text' | 'bg' | 'border' | 'from'): string {
    const found = tokensOf(className)
        .map((token) => new RegExp(`^${kind}-([a-z][a-z-]*)$`, 'u').exec(token)?.[1])
        .filter((name): name is string => name !== undefined && name in COLOURS);

    if (found.length !== 1) {
        throw new Error(`Expected one resting ${kind}-* colour in "${className}", found [${found.join(', ')}].`);
    }

    return COLOURS[found[0] as string] as string;
}

/**
 * The colour of the focus ring a surface paints: the ring reads `--cm-ring` (what the surface it sits on states) and falls
 * back to a role named in the class. With no `tone` only the fallback is read, which is a control outside every surface.
 */
function ringColour(className: string, tone?: SurfaceTone): string {
    const reads = /(?:^|\s)focus-visible:ring-\(--cm-ring,var\(--color-([a-z][a-z-]*)\)\)(?=\s|$)/u.exec(
        className,
    )?.[1];

    if (reads === undefined) {
        throw new Error(`Expected a focus-visible:ring-(--cm-ring,…) colour in "${className}".`);
    }

    const stated =
        tone === undefined ? undefined : /\[--cm-ring:var\(--color-([a-z-]+)\)\]/u.exec(surfaceToneClass(tone))?.[1];

    return COLOURS[stated ?? reads];
}

/** The fill a label sits on: the surface's own fill, or `paper` for a tier that paints none. */
function fillOf(className: string): string {
    const hasFill = tokensOf(className).some(
        (token) => /^(bg|from)-[a-z]/u.test(token) && !token.startsWith('bg-gradient'),
    );

    if (!hasFill) {
        return role.paper;
    }

    return tokensOf(className).some((token) => token.startsWith('from-'))
        ? restingColour(className, 'from')
        : restingColour(className, 'bg');
}

describe('buttonSurfaceClass — geometry', () => {
    /**
     * REWRITTEN for owner ruling B1 (parity item 3): the E2 I12 pointer reset (`md:pointer-fine:min-h-0`) is GONE. It
     * drew a desktop `md` button at 40 px (measured in AppSnackbars), and B1 allows 44 or 52. The floor now holds at
     * every width and for every pointer. Mutation lens: bring any `min-h-0` reset back and a row fails.
     */
    it('keeps the 44px floor at every width and for every pointer, with no min-h reset of any kind', () => {
        for (const { name, className } of SURFACES) {
            expect(tokensOf(className), name).toContain('min-h-11');
            expect(
                tokensOf(className).filter((token) => /min-h-0$/u.test(token)),
                name,
            ).toEqual([]);
        }
    });

    it('sizes lg at 52, md at 44 and sm at 36 visual px', () => {
        expect(tokensOf(buttonSurfaceClass('primary', { size: 'lg' }))).toContain('min-h-13');
        expect(tokensOf(buttonSurfaceClass('primary', { size: 'md' }))).toContain('min-h-11');
        expect(tokensOf(buttonSurfaceClass('primary', { size: 'sm' }))).toContain('min-h-9');
    });

    it('gives the 36px sm button a 44px hit area, by an overlay four px above and below it', () => {
        const tokens = tokensOf(buttonSurfaceClass('secondary', { size: 'sm' }));

        expect(tokens).toContain('relative');
        expect(tokens).toContain("before:content-['']");
        expect(tokens).toContain('before:absolute');
        expect(tokens).toContain('before:-inset-y-1');
        expect(tokens).toContain('before:inset-x-0');
    });

    /**
     * E2 I2 — the radius is HALF the height at every size, not a full pill: on one line the browser clamps it to half
     * the box (a pill), and a label that wraps at 200% text becomes a rounded rectangle whose words stay inside the
     * curve. Read against each size's own height step, so the two cannot drift.
     */
    it('rounds every size to half its height, never to a full pill', () => {
        for (const size of SIZES) {
            const className = buttonSurfaceClass('primary', { size });
            const step = /(?:^|\s)min-h-(\d+)(?=\s|$)/u.exec(className)?.[1];

            expect(step, size).toBeDefined();
            expect(className, size).toContain(`rounded-[calc(var(--spacing)*${Number(step) / 2})]`);
            expect(className, size).not.toContain('rounded-full');
        }
    });

    it('lays out every tier as an inline-flex icon+label row', () => {
        for (const { name, className } of SURFACES) {
            expect(tokensOf(className), name).toEqual(expect.arrayContaining(['inline-flex', 'items-center']));
        }
    });

    /**
     * F5 (`evaluateFinal.md`): a flex row squeezed "Sort: Recently edited" to three lines at every width. A button never
     * shrinks below its label in a row, so the row wraps BETWEEN controls, never inside one; `max-w-full` keeps a label
     * longer than its whole container (200% text, §1.1's standing exception) wrapping inside the box, never overflowing.
     */
    it('never shrinks below its label in a flex row, and never grows past its container', () => {
        for (const variant of ['primary', 'secondary', 'ghost', 'quiet'] as const) {
            for (const size of SIZES) {
                const tokens = tokensOf(buttonSurfaceClass(variant, { size }));

                expect(tokens, `${variant} ${size}`).toContain('shrink-0');
                expect(tokens, `${variant} ${size}`).toContain('max-w-full');
            }
        }

        expect(tokensOf(buttonSurfaceClass('destructive', { tone: 'confirm' }))).toContain('shrink-0');
    });

    /**
     * F15 (`evaluateFinal.md`): a ghost text button that starts a line in a column (the eyebrow back link, Version
     * history) drew its box at the column edge, so its LABEL started 12-20 px inside the edge its siblings share. The edge
     * class pulls the box out by exactly the inline padding, read from the surface itself so the two cannot drift.
     */
    it('pulls a ghost button out by exactly its own inline padding, at every breakpoint', () => {
        const paddings = tokensOf(buttonSurfaceClass('ghost', { size: 'sm' })).filter((token) =>
            /(?:^|:)px-\d+$/u.test(token),
        );

        expect(paddings.length).toBeGreaterThan(0);
        expect([...tokensOf(GHOST_EDGE_CLASS)].sort()).toEqual(
            paddings.map((token) => token.replace(/px-(\d+)$/u, '-ms-$1')).sort(),
        );
    });

    // REWRITTEN for owner ruling B1 (2026-10-26, `componentFixes` issue 1): a button label is 16/600 with a 20 px
    // leading, the `cardTitle` role, no longer the 14/600 `label` role. Pinned on both the class and the emitted role.
    it('sets the label in the cardTitle type role (16/20/600), never the 14/600 label role', () => {
        for (const { name, className } of SURFACES) {
            expect(tokensOf(className), name).toContain('text-card-title');
            expect(tokensOf(className), name).not.toContain('text-label');
        }

        expect(webTypeRoles['card-title']).toEqual({
            size: '1rem',
            lineHeight: 'calc(20 / 16)',
            fontWeight: '600',
        });
    });
});

describe('buttonSurfaceClass — the state matrix (§1.10)', () => {
    // REWRITTEN in slice 2 (owner: primary buttons are ONE flat fill, `modernizeB.md` §3): the steel → ocean-dark
    // gradient is gone. The fill is the `action` role, the label `onAction`, and press/hover `actionPressed`.
    it('paints primary as ONE flat action fill with an onAction label, actionPressed on hover and press', () => {
        const tokens = tokensOf(buttonSurfaceClass('primary'));

        expect(tokens).toEqual(expect.arrayContaining(['bg-action', 'text-on-action']));
        expect(tokens).toEqual(expect.arrayContaining(['hover:bg-action-pressed', 'active:bg-action-pressed']));
        expect(tokens.filter((token) => /(?:^|:)(?:from|via|to|bg-gradient)-/u.test(token))).toEqual([]);
    });

    // REWRITTEN for ruling 3 (`componentFixes` issue 3, 2026-10-26): over paper and sheets the pressed fill is
    // `surfaceMuted`; the ink-alpha wash (`ink` at 6%) is dropped. `surfaceMuted` is a role, so it re-themes.
    it('paints secondary neutral: paper, a lineControl edge and an ink label, a surfaceMuted fill on hover and press', () => {
        const tokens = tokensOf(buttonSurfaceClass('secondary'));

        expect(tokens).toEqual(expect.arrayContaining(['bg-paper', 'border', 'border-line-control', 'text-ink']));
        // Its own paper fill presses to the paper wash wherever the surface's ink is not the paper's (§10c).
        expect(tokens).toEqual(expect.arrayContaining(PRESS_FILL_CLASS.paperPointer.split(' ')));
        expect(tokens).not.toEqual(expect.arrayContaining(PRESS_FILL_CLASS.pointer.split(' ')));
    });

    it('paints ghost as an actionText label with no fill and no edge, a surfaceMuted fill on hover and press', () => {
        const tokens = tokensOf(buttonSurfaceClass('ghost'));

        expect(tokens).toContain('text-action-text');
        expect(tokens.filter((token) => /^(bg|border|from)-/u.test(token))).toEqual([]);
        expect(tokens).toEqual(expect.arrayContaining(PRESS_FILL_CLASS.pointer.split(' ')));
    });

    // `componentFixes.md` §1 (owner approval 2026-10-26): the quiet tier has NO fill and NO edge at rest, because a tonal
    // fill now means "chip" (§4). Its label is `ink` (it was `inkMuted`: a Try again must not recede), and the glyph takes
    // `actionText` (`buttonGlyphClass`). Hover and press take the house ink wash every tier shares (`darkTheme.md` §1).
    it('paints quiet as an ink label with no fill and no edge at rest, a surfaceMuted fill on hover and press', () => {
        const tokens = tokensOf(buttonSurfaceClass('quiet'));

        expect(tokens).toContain('text-ink');
        expect(tokens).not.toContain('text-ink-muted');
        expect(tokens.filter((token) => /^(bg|border|from|shadow)(-|$)/u.test(token))).toEqual([]);
        expect(tokens).toEqual(expect.arrayContaining(PRESS_FILL_CLASS.pointer.split(' ')));
        expect(tokens).toContain('min-h-11');
    });

    // REWRITTEN for ruling 3: this used to forbid a surface-muted fill "at rest or on hover". The pressed fill over paper
    // IS surface-muted now, so only the RESTING half stands: at rest quiet paints nothing a chip could be mistaken for.
    it('⛔ gives quiet no surface a chip could be mistaken for: no surface-muted fill at rest', () => {
        expect(
            tokensOf(buttonSurfaceClass('quiet')).filter(
                (token) => !token.includes(':') && token.includes('surface-muted'),
            ),
        ).toEqual([]);
    });

    it('drops the ink-alpha wash from every tier', () => {
        for (const { name, className } of SURFACES) {
            expect(className, name).not.toMatch(/bg-ink\/\d/u);
        }
    });

    it('takes the glyph from actionText for quiet alone; every other tier draws it in its label colour', () => {
        expect(buttonGlyphClass('quiet')).toBe('text-action-text');

        for (const variant of ['primary', 'secondary', 'ghost', 'destructive'] as const) {
            expect(buttonGlyphClass(variant), variant).toBe('');
        }
    });

    // The recipe only turns the resolved tone into a class. WHEN a glyph is steel is `glyphToneOf`'s, and the type test
    // pins that only a secondary button can ask for the action tone.
    it('draws the glyph in actionText under the action tone, and quiet always', () => {
        expect(buttonGlyphClass('secondary', 'action')).toBe('text-action-text');
        expect(buttonGlyphClass('secondary', 'label')).toBe('');
        expect(buttonGlyphClass('secondary')).toBe('');
        expect(buttonGlyphClass('quiet', 'label')).toBe('text-action-text');
    });

    it('paints inline destructive as a danger label on the neutral surface', () => {
        const tokens = tokensOf(buttonSurfaceClass('destructive'));

        expect(tokens).toEqual(expect.arrayContaining(['bg-paper', 'border-line-control', 'text-danger-text']));
    });

    it('fills destructive with error only in its confirm tone', () => {
        // `dangerText` is light in the dark theme, so it cannot be a pressed FILL: the press darkens the fill itself.
        expect(tokensOf(buttonSurfaceClass('destructive', { tone: 'confirm' }))).toEqual(
            expect.arrayContaining([
                'bg-danger',
                'text-on-action',
                'hover:bg-danger-pressed',
                'active:bg-danger-pressed',
            ]),
        );
        expect(tokensOf(buttonSurfaceClass('destructive'))).not.toContain('bg-danger');
    });

    // D15: every colour a tier paints is a ROLE, so the surface re-themes through the dark block.
    it('takes every colour from a role, in every tier and state', () => {
        const roleNames = new Set(Object.keys(role).map(kebab));
        const colourUtility = /^(?:bg|text|border|ring|from|via|to)-([a-z][a-z-]*?)(?:\/\d+)?$/u;
        // The type roles also take `text-*`; they are read from the emitted roles, not from a second list.
        const typeRoleNames = new Set(Object.keys(webTypeRoles));

        for (const { name, className } of SURFACES) {
            const colours = tokensOf(className)
                .map((token) => colourUtility.exec(token.split(':').at(-1) ?? '')?.[1])
                .filter(
                    (colour): colour is string =>
                        colour !== undefined && !typeRoleNames.has(colour) && !/^(?:\d|offset)/u.test(colour),
                );

            expect(
                colours.filter((colour) => !roleNames.has(colour)),
                name,
            ).toEqual([]);
        }
    });

    it('lets coral into no control, at rest or on hover (owner: "Coral leaves every control")', () => {
        for (const { name, className } of SURFACES) {
            expect(className, name).not.toMatch(/coral/u);
        }
    });

    it('gives every tier a different surface', () => {
        expect(new Set(SURFACES.map(({ className }) => className)).size).toBe(SURFACES.length);
    });

    it('labels every tier at 4.5:1 or better on its own fill', () => {
        for (const { name, className } of SURFACES) {
            expect(wcagContrast(restingColour(className, 'text'), fillOf(className)), name).toBeGreaterThanOrEqual(
                AA_TEXT,
            );
        }
    });

    it('edges the outlined tiers at 3:1 or better against paper and the canvas (SC 1.4.11)', () => {
        for (const [variant, className] of [
            ['secondary', buttonSurfaceClass('secondary')],
            ['destructive', buttonSurfaceClass('destructive')],
        ] as const) {
            const edge = restingColour(className, 'border');

            expect(wcagContrast(edge, role.paper), variant).toBeGreaterThanOrEqual(AA_UI_COMPONENT);
            expect(wcagContrast(edge, role.canvas), variant).toBeGreaterThanOrEqual(AA_UI_COMPONENT);
        }
    });

    it('draws the focusRing role, two px wide and two px off, at 3:1 or better on every surface a button sits on', () => {
        for (const { name, className } of SURFACES) {
            expect(ringColour(className), name).toBe(role.focusRing);
            expect(tokensOf(className), name).toEqual(
                expect.arrayContaining(['focus-visible:ring-2', 'focus-visible:ring-offset-2']),
            );

            for (const backdrop of [role.paper, role.canvas, palette.pearl]) {
                expect(wcagContrast(ringColour(className), backdrop), name).toBeGreaterThanOrEqual(AA_UI_COMPONENT);
            }
        }
    });

    it('rings in the tone of the surface it sits on, and in focusRing with no surface at all', () => {
        for (const { name, className } of SURFACES) {
            expect(ringColour(className), `${name} outside every surface`).toBe(role.focusRing);
            expect(ringColour(className, 'inverse'), `${name} on inverse`).toBe(role.inverseAction);
            expect(ringColour(className, 'paper'), `${name} on paper`).toBe(role.focusRing);
            expect(wcagContrast(ringColour(className, 'inverse'), role.inverse), name).toBeGreaterThanOrEqual(
                AA_UI_COMPONENT,
            );
        }
    });

    it('dims a disabled control to 40%', () => {
        for (const { name, className } of SURFACES) {
            expect(tokensOf(className), name).toContain('disabled:opacity-40');
        }
    });

    it('carries the busy treatment, since a busy button stays focusable rather than natively disabled', () => {
        for (const { name, className } of SURFACES) {
            expect(className, name).toContain(BUSY_CONTROL_CLASS);
        }
    });
});

describe('buttonSurfaceClass — defaults', () => {
    it('defaults to the primary tier at md', () => {
        expect(buttonSurfaceClass()).toBe(buttonSurfaceClass('primary', { size: 'md' }));
    });

    it('defaults destructive to its inline tone', () => {
        expect(buttonSurfaceClass('destructive')).toBe(buttonSurfaceClass('destructive', { tone: 'inline' }));
    });
});

// Ruling 3: a pressed button keeps its label colour on the NEW fill. Mutation lens: any fill that drops one of these
// under 4.5:1 in either theme fails.
describe('the surfaceMuted press fill keeps every pressable label readable (SC 1.4.3), in both themes', () => {
    it.each([
        ['ink (secondary, quiet)', 'ink'],
        ['actionText (ghost)', 'actionText'],
        ['dangerText (destructive inline)', 'dangerText'],
    ] as const)('%s on surfaceMuted', (_name, label) => {
        expect(wcagContrast(role[label], role.surfaceMuted)).toBeGreaterThanOrEqual(AA_TEXT);
        expect(wcagContrast(roleDark[label], roleDark.surfaceMuted)).toBeGreaterThanOrEqual(AA_TEXT);
    });

    it('ink on lineDivider, the chip press fill', () => {
        expect(wcagContrast(role.ink, role.lineDivider)).toBeGreaterThanOrEqual(AA_TEXT);
        expect(wcagContrast(roleDark.ink, roleDark.lineDivider)).toBeGreaterThanOrEqual(AA_TEXT);
    });
});

// The cooking page's two filled tiers of the soft action colour. Mutation lens: swap their fills, take the shadow off
// `raised`, or pick a label under 4.5:1 in either theme, and a row fails.
describe('buttonSurfaceClass — the soft and raised tiers', () => {
    it.each([
        ['soft', 'bg-chip-fill', 'chipFill'],
        ['raised', 'bg-back-fill', 'backFill'],
    ] as const)('%s wears its own fill and the soft action label, readable in both themes', (variant, fill, name) => {
        const tokens = tokensOf(buttonSurfaceClass(variant));

        expect(tokens).toEqual(expect.arrayContaining([fill, 'text-on-action-soft']));
        expect(tokens).toEqual(expect.arrayContaining(PRESS_FILL_CLASS.pointer.split(' ')));

        for (const theme of [role, roleDark]) {
            expect(wcagContrast(theme.onActionSoft, theme[name])).toBeGreaterThanOrEqual(AA_TEXT);
            expect(wcagContrast(theme.onActionSoft, theme.surfaceMuted)).toBeGreaterThanOrEqual(AA_TEXT);
        }
    });

    it('casts a shadow only where it is raised', () => {
        expect(tokensOf(buttonSurfaceClass('raised'))).toContain('shadow-sm');
        expect(tokensOf(buttonSurfaceClass('soft'))).not.toContain('shadow-sm');
    });
});

describe('buttonToggleSurfaceClass — a switch that wears the secondary button (`componentFixes` issue 6)', () => {
    it('is the secondary surface exactly while unselected, at every size', () => {
        for (const size of SIZES) {
            expect(buttonToggleSurfaceClass(false, size), size).toBe(buttonSurfaceClass('secondary', { size }));
        }
    });

    it('swaps only the fill and the edge colour when selected: same geometry, same edge width', () => {
        const off = tokensOf(buttonToggleSurfaceClass(false));
        const on = tokensOf(buttonToggleSurfaceClass(true));
        const colour = (token: string): boolean => /^(?:bg|border|text|hover:bg|active:bg|active:ring)-/u.test(token);

        expect(on.filter((token) => !colour(token))).toEqual(off.filter((token) => !colour(token)));
        expect(on).toEqual(expect.arrayContaining(['bg-selected-fill', 'border-selected-edge']));
        expect(on).not.toContain('bg-paper');
        expect(on).not.toContain('border-line-control');
    });

    // `componentFixes` §5: pressing a switch that is ON shows a 2 px `selectedEdge`. A 1 px inset ring over the 1 px border
    // makes the 2 px without changing the box, so nothing around the control moves. Off keeps Button's own fill press.
    it('presses to a 2 px selectedEdge while on (1 px border + 1 px inset ring), and only while on', () => {
        const on = tokensOf(buttonToggleSurfaceClass(true));

        expect(on).toEqual(expect.arrayContaining(['active:ring-1', 'active:ring-inset', 'active:ring-selected-edge']));
        expect(on.filter((token) => /^active:/u.test(token))).not.toContain('active:bg-surface-muted');
        expect(tokensOf(buttonToggleSurfaceClass(false)).filter((token) => token.startsWith('active:ring'))).toEqual(
            [],
        );
        // The off switch wears the secondary surface, so it presses to the paper wash too (§10c).
        expect(tokensOf(buttonToggleSurfaceClass(false))).toEqual(
            expect.arrayContaining(PRESS_FILL_CLASS.paperPointer.split(' ')),
        );
    });

    it('keeps the label readable at 4.5:1 on the selected fill and the edge at 3:1 against paper (SC 1.4.3, 1.4.11)', () => {
        const className = buttonToggleSurfaceClass(true);

        expect(wcagContrast(restingColour(className, 'text'), fillOf(className))).toBeGreaterThanOrEqual(AA_TEXT);
        expect(wcagContrast(restingColour(className, 'border'), role.paper)).toBeGreaterThanOrEqual(AA_UI_COMPONENT);
    });
});

// The press fill is read from the SURFACE (`componentFixes.md` §10): a neutral tier wears `PRESS_FILL_CLASS.pointer`, which
// reads the inherited `--cm-press`, so there is no per-call "over" and no second press. Mutation lens: write
// `hover:bg-surface-muted` or `hover:bg-line-divider` back into a tier and a test below fails.
describe('buttonSurfaceClass — the press fill is the surface’s', () => {
    const POINTER = PRESS_FILL_CLASS.pointer.split(' ');
    const PAPER_POINTER = PRESS_FILL_CLASS.paperPointer.split(' ');

    // A tier that paints its own paper fill reads --cm-paper-press, the rest --cm-press (`componentFixes.md` §10c).
    it.each([
        ['secondary', buttonSurfaceClass('secondary')],
        ['destructive inline', buttonSurfaceClass('destructive')],
    ])('%s presses to the paper wash the surface states, and to no fixed colour', (_name, className) => {
        const tokens = tokensOf(className);

        expect(tokens).toEqual(expect.arrayContaining(PAPER_POINTER));
        expect(tokens).not.toEqual(expect.arrayContaining(POINTER));
        expect(tokens.filter((token) => /^(?:hover|active):bg-(?:surface-muted|line-divider)$/u.test(token))).toEqual(
            [],
        );
    });

    it.each([
        ['ghost', buttonSurfaceClass('ghost')],
        ['quiet', buttonSurfaceClass('quiet')],
    ])('%s presses to the surface’s --cm-press and to no fixed colour', (_name, className) => {
        const tokens = tokensOf(className);

        expect(tokens).toEqual(expect.arrayContaining(POINTER));
        expect(tokens.filter((token) => /^(?:hover|active):bg-(?:surface-muted|line-divider)$/u.test(token))).toEqual(
            [],
        );
    });

    it('draws the focus ring from the one recipe, its gap the surface’s fill', () => {
        for (const { name, className } of SURFACES) {
            expect(tokensOf(className), name).toEqual(expect.arrayContaining(FOCUS_RING_CLASS.offset.split(' ')));
            expect(className, name).not.toContain('ring-offset-canvas');
        }
    });

    it('takes its size and destructive tone as named options, and no surface', () => {
        expect(buttonSurfaceClass('ghost', { size: 'sm' })).toContain('min-h-9');
        expect(tokensOf(buttonSurfaceClass('destructive', { tone: 'confirm' }))).toContain('bg-danger');
        expect(buttonSurfaceClass('destructive', { size: 'lg', tone: 'inline' })).toBe(
            buttonSurfaceClass('destructive', { size: 'lg' }),
        );
    });

    // dangerPressed replaces `danger/90`: the alpha had no native role, so the confirm button did not change on press there.
    it('presses a confirm to the dangerPressed role, not an alpha of danger', () => {
        const tokens = tokensOf(buttonSurfaceClass('destructive', { tone: 'confirm' }));

        expect(tokens).toEqual(expect.arrayContaining(['hover:bg-danger-pressed', 'active:bg-danger-pressed']));
        expect(tokens.some((token) => token.includes('danger/90'))).toBe(false);
    });

    it('leaves the filled tiers on their own darkening press, whatever the surface', () => {
        expect(tokensOf(buttonSurfaceClass('primary'))).not.toEqual(expect.arrayContaining(POINTER));
        expect(tokensOf(buttonSurfaceClass('destructive', { tone: 'confirm' }))).not.toEqual(
            expect.arrayContaining(POINTER),
        );
    });
});

describe('the cooking page’s button size', () => {
    it('pads 12 by 8 at every width, with half its height as the radius', () => {
        const tokens = tokensOf(buttonSurfaceClass('soft', { size: 'lgSnug' }));

        expect(tokens).toEqual(
            expect.arrayContaining(['px-[12px]', 'py-[8px]', 'gap-[8px]', 'rounded-[calc(max(52px,1.5rem+16px)/2)]']),
        );
        expect(tokens.filter((token) => /(?:^|:)px-/u.test(token))).toEqual(['px-[12px]']);
    });

    it.each([
        ['lg', 'w-13'],
        ['md', 'w-11'],
        ['sm', 'w-9'],
        ['lgSnug', 'w-[max(52px,1.5rem+16px)]'],
    ] as const)('makes a sign-only %s button as wide as it is high', (size, width) => {
        expect(tokensOf(buttonSquareClass(size))).toEqual(expect.arrayContaining([width, 'px-0!']));
    });
});
