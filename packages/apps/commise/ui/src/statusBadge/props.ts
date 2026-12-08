/**
 * @module @commise/ui/status-badge — the shared contract of the design-system `StatusBadge`: a short word about a state,
 * as a filled badge that is not pressable (spec §1.4, §1.6, §1.11).
 *
 * A badge names a STATUS from a closed list, and the badge owns its colours and glyph; there is no free tone
 * (`docs/architecture/uiOverhaulBlueprint.md` Part B). The list holds the blueprint's recipe statuses and the two
 * ingredient-line statuses the badge already carried, which the blueprint's list did not account for:
 *
 * - `draft`, `hidden`, `private`, `public` — a recipe's publication status: neutral, each with its own glyph (§1.4 "Status").
 * - `pro` — the premium badge; `soon` — a placeholder's "coming soon".
 * - `note` — a quiet fact about an ingredient line ("Custom"); `attention` — something the cook can act on ("Needs
 *   review").
 *
 * The words stay the caller's (`children`), because they are localised copy and `@commise/ui` holds no catalogue.
 */
import type { IconName } from '../icon/props.js';
import { statusTone, type RecipeStatus } from '../tokens/tones.js';
import type { TypeRole } from '../tokens/typography.js';

/** Every status a badge can state. */
export const BADGE_STATUSES = ['draft', 'hidden', 'private', 'public', 'pro', 'soon', 'note', 'attention'] as const;

/** A status a badge can state. */
export type BadgeStatus = (typeof BADGE_STATUSES)[number];

/** The glyph a recipe status draws beside its word, read from the status tones so it is stated once. */
export const STATUS_GLYPH: Readonly<Record<RecipeStatus, IconName>> = {
    draft: statusTone.draft.icon,
    hidden: statusTone.hidden.icon,
    private: statusTone.private.icon,
    public: statusTone.public.icon,
};

/** The glyph each status draws before its words, or `null` for a status that is only words. */
export const BADGE_GLYPH: Readonly<Record<BadgeStatus, IconName | null>> = {
    ...STATUS_GLYPH,
    pro: null,
    soon: null,
    note: null,
    attention: null,
};

/** The cross-platform `StatusBadge` contract. */
export interface StatusBadgeProps {
    /** The status the badge states. */
    readonly status: BadgeStatus;
    /** The badge's words. Announced with the text the badge sits in; never hidden. */
    readonly children: string;
    /**
     * Drawn on a picture, such as PRO on a card cover: native keeps the words at their own size at every text scale, so
     * they cannot grow over the picture, and the caller states the same word in its text at the scaled size (designer
     * ruling 2026-11-01, M-1). Web text grows by the page zoom with everything around it, so web ignores it.
     */
    readonly onPicture?: boolean;
}

/** The type role of a status badge's label. Its label and its glyph (`Icon`'s `scaleWith`) both read it. */
export const STATUS_BADGE_LABEL_ROLE = 'caption' satisfies TypeRole;

/**
 * The height of a one-line box that holds a web status badge whole, at any root text size (#558): the badge's 24 px floor,
 * or its caption line plus its `py-0.5` and the neutral tone's two 1 px edges (PRO and attention have none, so theirs is 2 px
 * of slack). Stated here, beside the classes it measures, and held to them by a test in `StatusBadge.test.tsx`. `lh` needs
 * Safari 16.4 and Firefox 120.
 */
export const STATUS_BADGE_LINE_HEIGHT_CLASS = 'h-[max(1.5rem,calc(1lh+0.25rem+2px))]';
