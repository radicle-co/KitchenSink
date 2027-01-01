/**
 * The ONE focus-ring recipe (`componentFixes.md` §10). The gap between a control and its ring is the colour of the
 * surface the control sits on, read from the inherited `--cm-surface` with the canvas as the fallback; a floating
 * control (no single surface) takes a two-tone ring instead (§10a, WCAG 2.4.11 and 2.4.13).
 *
 * Mutation lens: restore `ring-offset-canvas` in `offset`, or drop the fallback, and a test below fails.
 */
import { describe, expect, it } from 'vitest';

import { kebab } from '../../tokens/emit.js';
import { RING_VAR, SURFACE_TONES, SURFACE_VAR } from '../../surfaceTone/surfaceTone.js';
import { FOCUS_RING_CLASS } from '../focusRingClass.js';

const tokens = (classes: string): readonly string[] => classes.split(/\s+/u);

describe('FOCUS_RING_CLASS', () => {
    it('has the five recipes and no more', () => {
        expect(Object.keys(FOCUS_RING_CLASS).sort((a, b) => a.localeCompare(b))).toEqual([
            'floating',
            'inset',
            'offset',
            'peer',
            'within',
        ]);
    });

    it('offset: a 2 px ring, 2 px off, the gap read from --cm-surface and falling back to the canvas', () => {
        expect(tokens(FOCUS_RING_CLASS.offset)).toEqual(
            expect.arrayContaining([
                'focus-visible:outline-none',
                'focus-visible:ring-2',
                'focus-visible:ring-(--cm-ring,var(--color-focus-ring))',
                'focus-visible:ring-offset-2',
                `focus-visible:ring-offset-(${SURFACE_VAR},var(--color-${kebab(SURFACE_TONES.canvas.fill)}))`,
            ]),
        );
    });

    it('peer: an inside ring drawn by a later sibling while the peer itself has the focus', () => {
        for (const name of tokens(FOCUS_RING_CLASS.peer).filter((token) => token.includes('ring'))) {
            expect(name).toMatch(/^peer-focus-visible:ring-/u);
        }

        expect(tokens(FOCUS_RING_CLASS.peer)).toEqual(
            expect.arrayContaining(['hidden', 'peer-focus-visible:block', 'peer-focus-visible:ring-inset']),
        );
    });

    it('within: the same ring behind has-[:focus-visible]', () => {
        expect(tokens(FOCUS_RING_CLASS.within)).toEqual(
            expect.arrayContaining([
                'has-[:focus-visible]:ring-2',
                'has-[:focus-visible]:ring-(--cm-ring,var(--color-focus-ring))',
                'has-[:focus-visible]:ring-offset-2',
                `has-[:focus-visible]:ring-offset-(${SURFACE_VAR},var(--color-${kebab(SURFACE_TONES.canvas.fill)}))`,
            ]),
        );
    });

    it('inset: an inside ring with no offset, so it needs no surface', () => {
        expect(FOCUS_RING_CLASS.inset).toContain('focus-visible:ring-inset');
        expect(FOCUS_RING_CLASS.inset).not.toContain('ring-offset');
    });

    it('floating: a 2 px paperOverlay inner band, then a 2 px focusRing outer ring, whatever is behind', () => {
        expect(tokens(FOCUS_RING_CLASS.floating)).toEqual(
            expect.arrayContaining([
                'focus-visible:ring-2',
                'focus-visible:ring-focus-ring',
                'focus-visible:ring-offset-2',
                `focus-visible:ring-offset-${kebab('paperOverlay')}`,
            ]),
        );
        expect(FOCUS_RING_CLASS.floating).not.toContain(SURFACE_VAR);
    });

    it('floating reads nothing from the surface, so a ring over a photo is the same inside an inverse surface', () => {
        expect(FOCUS_RING_CLASS.floating).toContain('focus-visible:ring-focus-ring');
        expect(FOCUS_RING_CLASS.floating).not.toContain(RING_VAR);
    });

    it('every surface-reading recipe reads the ring colour the surface states, and none names a colour of its own', () => {
        for (const classes of [FOCUS_RING_CLASS.offset, FOCUS_RING_CLASS.within, FOCUS_RING_CLASS.inset]) {
            expect(classes).toContain(`ring-(${RING_VAR},var(--color-focus-ring))`);
            expect(classes).not.toMatch(/ring-(?:focus-ring|inverse-action)/u);
        }
    });

    it('never names the canvas as a fixed offset colour', () => {
        for (const classes of Object.values(FOCUS_RING_CLASS)) {
            expect(classes).not.toContain('ring-offset-canvas');
        }
    });
});
