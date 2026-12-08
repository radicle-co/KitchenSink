/**
 * The status badge (web) — a short word about a state, as a filled, non-pressable badge (spec §1.4, §1.6, §1.11).
 *
 * ⚠️ REWRITTEN in slice 2 of the UI overhaul. The free `tone` prop is gone (blueprint Part B, StatusBadge): a badge names
 * a STATUS from a closed list and the badge owns its colours and glyph. The list is the blueprint's recipe statuses
 * (`draft`, `private`, `public`, `pro`, `soon`) plus the two ingredient-line statuses the badge already carried
 * (`note` for the old neutral tone, `attention` for caution), which the blueprint did not account for. The radius is
 * `sm`, not half the line: a one-line badge on the old radius drew a pill, and only pressable controls are pills.
 *
 * - The words ARE the content: plain text, no role, never hidden. A recipe status adds its glyph, so the status never
 *   rests on colour alone (SC 1.4.1).
 * - It is FILLED, never dashed: a dashed outline is `StandIn`'s mark for words standing in for a missing name.
 * - It wraps inside itself and is never cut off, because it flows inside the text it qualifies.
 * - Each status's label clears 4.5:1 on its fill. `attention` takes the recorded fallback: an `ink` label on the
 *   `attentionTint`, because the spec's `attention` text measured below 4.5:1 on its own tint (slice 1).
 */
import { cleanup, render, screen } from '@testing-library/react';
import { wcagContrast } from 'culori';
import { afterEach, describe, expect, it } from 'vitest';

import { palette, role } from '../../tokens/colors.js';
import { kebab } from '../../tokens/emit.js';
import { proTone } from '../../tokens/tones.js';
import { StatusBadge } from '../StatusBadge.js';
import { BADGE_STATUSES, STATUS_BADGE_LINE_HEIGHT_CLASS, type BadgeStatus } from '../props.js';

afterEach(cleanup);

/** WCAG 2.2 SC 1.4.3, normal-size text. */
const AA_TEXT = 4.5;

/** Every colour a utility can name: the palette, and the roles under their emitted kebab names. */
const COLOURS: Readonly<Record<string, string>> = {
    ...palette,
    ...Object.fromEntries(Object.entries(role).map(([name, value]) => [kebab(name), value])),
    // The PRO pair (light), emitted as `--color-pro-*` and overridden in the dark block.
    'pro-fill': proTone.fill,
    'pro-ink': proTone.text,
};

/** The colour a `bg-*` or `text-*` utility in the badge's classes names. */
function colourOf(className: string, kind: 'bg' | 'text'): string {
    const names = className
        .split(/\s+/u)
        .map((token) => new RegExp(`^${kind}-([a-z][a-z-]*)$`, 'u').exec(token)?.[1])
        .filter((name): name is string => name !== undefined && name in COLOURS);

    if (names.length !== 1) {
        throw new Error(`Expected one ${kind}-* colour in "${className}", found [${names.join(', ')}].`);
    }

    return COLOURS[names[0] as string] as string;
}

/** The badge element around a word: the word's own element sits directly inside it. */
const badgeOf = (word: string): HTMLElement => {
    const badge = screen.getByText(word).parentElement;

    if (badge === null) {
        throw new Error(`no badge around ${word}`);
    }

    return badge;
};

describe('StatusBadge (web)', () => {
    it('renders its words as plain text, exposed to assistive technology', () => {
        render(<StatusBadge status="note">Custom</StatusBadge>);

        const badge = badgeOf('Custom');

        expect(badge.getAttribute('aria-hidden')).toBeNull();
        expect(badge.getAttribute('role')).toBeNull();
        expect(badge.getAttribute('aria-label')).toBeNull();
    });

    // hiddenViews U4: the eye-off glyph is decorative, so the badge's accessible name is exactly its words.
    it('names the hidden badge by its words alone: no label, a decorative glyph, no extra text', () => {
        const { container } = render(<StatusBadge status="hidden">Hidden</StatusBadge>);

        const badge = badgeOf('Hidden');

        expect(badge.textContent).toBe('Hidden');
        expect(container.textContent).toBe('Hidden');
        expect(badge.getAttribute('aria-label')).toBeNull();
        expect(badge.getAttribute('role')).toBeNull();
        expect(badge.querySelector('svg.lucide-eye-off')?.getAttribute('aria-hidden')).toBe('true');
    });

    it('is a filled badge, never a dashed outline, so it cannot pass for a stand-in name', () => {
        for (const status of BADGE_STATUSES) {
            const { unmount } = render(<StatusBadge status={status}>Word</StatusBadge>);

            expect(badgeOf('Word').className, status).toMatch(/(?:^|\s)bg-/u);
            expect(badgeOf('Word').className, status).not.toContain('border-dashed');
            unmount();
        }
    });

    it('labels every status at 4.5:1 or better on its own fill', () => {
        for (const status of BADGE_STATUSES) {
            const { unmount } = render(<StatusBadge status={status}>Word</StatusBadge>);
            const className = badgeOf('Word').className;

            expect(wcagContrast(colourOf(className, 'text'), colourOf(className, 'bg')), status).toBeGreaterThanOrEqual(
                AA_TEXT,
            );
            unmount();
        }
    });

    // REWRITTEN for componentFixes §7: neutral is paper under inkMuted (it was pearl under ink, and vanished on a pearl
    // parent), told apart by the glyph, never amber.
    it('paints the recipe statuses neutral — paper and inkMuted, never amber — told apart by their glyph', () => {
        const glyphs: Readonly<Record<'draft' | 'hidden' | 'private' | 'public', string>> = {
            draft: 'lucide-pencil-line',
            hidden: 'lucide-eye-off',
            private: 'lucide-lock',
            public: 'lucide-globe',
        };

        for (const [status, glyph] of Object.entries(glyphs) as [keyof typeof glyphs, string][]) {
            const { unmount } = render(<StatusBadge status={status}>Word</StatusBadge>);
            const badge = badgeOf('Word');

            expect(colourOf(badge.className, 'bg'), status).toBe(role.paper);
            expect(colourOf(badge.className, 'text'), status).toBe(role.inkMuted);
            expect(badge.querySelector(`svg.${glyph}`), status).not.toBeNull();
            expect(badge.querySelector('svg')?.getAttribute('aria-hidden'), status).toBe('true');
            unmount();
        }
    });

    // REWRITTEN for the redesign: PRO is a neutral chip (`surfaceMuted` under `ink`), as every status is, and it
    // re-themes (`--color-pro-fill` / `--color-pro-ink` have a dark value). It used to be a tan fill fixed in both themes.
    it('paints PRO as a neutral chip that re-themes', () => {
        render(<StatusBadge status="pro">PRO</StatusBadge>);

        expect(colourOf(badgeOf('PRO').className, 'bg')).toBe(proTone.fill);
        expect(colourOf(badgeOf('PRO').className, 'text')).toBe(proTone.text);
    });

    it('takes the ink-on-tint fallback for attention, and inkMuted on paper for a note', () => {
        render(
            <>
                <StatusBadge status="attention">Needs review</StatusBadge>
                <StatusBadge status="note">Custom</StatusBadge>
            </>,
        );

        expect(colourOf(badgeOf('Needs review').className, 'bg')).toBe(role.attentionTint);
        expect(colourOf(badgeOf('Needs review').className, 'text')).toBe(role.ink);
        expect(colourOf(badgeOf('Custom').className, 'text')).toBe(role.inkMuted);
    });

    // componentFixes §7: a neutral badge is paper with a 1 px lineDivider edge, so it reads on canvas, paper and
    // surfaceMuted alike. Mutation lens: fill it surfaceMuted again, or drop the edge, and a row fails.
    it.each(['draft', 'hidden', 'private', 'public', 'soon', 'note'] satisfies BadgeStatus[])(
        '%s keeps its own paper fill and a lineDivider edge on a surfaceMuted parent',
        (status) => {
            render(
                <div className="bg-surface-muted">
                    <StatusBadge status={status}>Word</StatusBadge>
                </div>,
            );
            const tokens = badgeOf('Word').className.split(/\s+/u);

            expect(tokens).toContain('bg-paper');
            expect(tokens).not.toContain('bg-surface-muted');
            expect(tokens).toContain('border');
            expect(tokens).toContain('border-line-divider');
            expect(tokens).toContain('text-ink-muted');
        },
    );

    it.each(['pro', 'attention'] satisfies BadgeStatus[])('%s draws no neutral edge: its fill is its own', (status) => {
        render(<StatusBadge status={status}>Word</StatusBadge>);

        expect(badgeOf('Word').className.split(/\s+/u)).not.toContain('border-line-divider');
    });

    it('draws no glyph for the statuses that are only words', () => {
        for (const status of ['pro', 'soon', 'note', 'attention'] satisfies BadgeStatus[]) {
            const { unmount } = render(<StatusBadge status={status}>Word</StatusBadge>);

            expect(badgeOf('Word').querySelector('svg'), status).toBeNull();
            unmount();
        }
    });

    it('flows inline with the text it qualifies, and wraps inside itself without being cut off', () => {
        render(<StatusBadge status="attention">Choose a match</StatusBadge>);

        const className = badgeOf('Choose a match').className;

        expect(className).toContain('inline-flex');
        expect(className).toContain('max-w-full');
        expect(className).not.toMatch(/\b(truncate|whitespace-nowrap|text-ellipsis|shrink-0|ml-auto)\b/u);
    });

    it('is a 24px badge with the sm radius, never a pill (it is not pressable)', () => {
        render(<StatusBadge status="draft">Draft</StatusBadge>);

        const className = badgeOf('Draft').className;

        expect(className).toContain('rounded-sm');
        expect(className).toContain('min-h-6');
        expect(className).not.toContain('rounded-full');
    });
});

/**
 * The one-line box a caller draws round a badge (#558) restates the badge's box: a 24 px floor, `py-0.5` and the neutral
 * tone's 1 px edges. If the badge's padding, floor or border changes, this fails until the exported height follows.
 */
describe('STATUS_BADGE_LINE_HEIGHT_CLASS', () => {
    it('states the height of the badge it sits round: the floor, the padding and the neutral edges', () => {
        render(<StatusBadge status="private">Private</StatusBadge>);
        const badge = screen.getByText('Private').parentElement;

        expect(badge).toBeInstanceOf(HTMLElement);
        expect(badge?.className).toMatch(/\bmin-h-6\b/u);
        expect(badge?.className).toMatch(/\bpy-0\.5\b/u);
        expect(badge?.className).toMatch(/\bborder\b/u);
        expect(badge?.className).toMatch(/\btext-caption\b/u);
        expect(STATUS_BADGE_LINE_HEIGHT_CLASS).toBe('h-[max(1.5rem,calc(1lh+0.25rem+2px))]');
    });
});
