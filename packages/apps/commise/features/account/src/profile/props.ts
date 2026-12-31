/**
 * @module @commise/features-account/profile/props — the platform-neutral contract of the Profile page's render
 * leaves (`docs/design/uiOverhaul/buildSpec.md` §9.1). The web (`.tsx`) and native (`.native.tsx`) leaves implement
 * exactly these props; the page that composes them (an app's orchestration) fetches and writes, they only draw.
 */
import type { ReactNode } from 'react';

import type { ProfileRead } from './model.js';

/** A grouped list: an optional H2 and the rows under it. */
export interface ProfileGroupProps {
    /** The group's heading ("Preferences", "Danger zone"). Absent for the unlabelled middle group. */
    readonly heading?: string;
    /** The accessible name of a group with no visible heading. */
    readonly label?: string;
    /** The rows. */
    readonly children: ReactNode;
}

/**
 * A label with its value: beside it at the end of the line, or under it at the start when the column has too little room
 * for the text size (designer ruling 2026-11-01, `nativeBoards/designAnswers.md`). The rows that show a value draw it
 * through this pair, so the rule is written once per platform.
 */
export interface LabelValuePairProps {
    /**
     * The label: the caller's own element, so it keeps its colour, its hint and, on web, its id. Beside the value it
     * never shrinks, so it never breaks inside a word; a long hint beside a value is not a shape any row draws today.
     */
    readonly label: ReactNode;
    /** The value. It wraps and never truncates. */
    readonly value: string;
    /** Web only: the value's id, so a control can be described by it. Native ignores it. */
    readonly valueId?: string;
}

/** A pressable row (56 px): a label, a value, an optional hint, and a chevron when it opens something. */
export interface ProfileRowProps {
    readonly label: string;
    /** The current value. It wraps and never truncates, and stacks under the label when the row has little room. */
    readonly value?: string;
    /**
     * A caption under the label (the danger rows' consequence). On native, beside a `value` it is a line under the label
     * and the value.
     */
    readonly hint?: string;
    /** Native only: what a screen reader says last, about what the press does. Web ignores it. */
    readonly spokenHint?: string;
    /** `ink` for ordinary rows. `danger` for the danger zone's text. */
    readonly tone: 'ink' | 'danger';
    /** Whether a chevron says the row opens something. */
    readonly chevron: boolean;
    /** The row is mid-action: it cannot be pressed again and says so to assistive tech. */
    readonly busy?: boolean;
    /**
     * The row's action is DONE and cannot run again ("Account closed"). Presses are ignored and it reads as disabled,
     * but it is not `busy` (nothing is in flight), not dimmed (it is a fact, not an unavailable control), and on web it
     * stays focusable so focus is never dropped (SC 2.4.3). `busy` and `inert` never hold together.
     */
    readonly inert?: boolean;
    readonly onPress: () => void;
    /** Web only: where a link row goes, so a modified click still works. Native ignores it. */
    readonly href?: string;
    /**
     * Native only: a count the host advances when the sheet this row opened closes. A change takes the screen-reader
     * cursor back to the row (WCAG 2.4.3; `buildSpec.md` §10 "Dialogs and sheets"), because React Native cannot say
     * where the cursor was. The first value moves nothing. Web ignores it: Radix returns focus to the opener itself.
     */
    readonly focusSignal?: number;
}

/** A read-only Profile row: a label and a fact the cook cannot change here. */
export interface ProfileFactRowProps {
    readonly label: string;
    readonly value: string;
}

/** The header: the avatar disc, the name and the email — or its loading skeleton, or its failure. */
export interface ProfileHeaderProps {
    readonly read: ProfileRead;
    /** The cook's initials, empty when there is no name. */
    readonly initials: string;
    /** Retry the read (the failed state). */
    readonly onRetry: () => void;
    /**
     * Native only: the host's own avatar control, drawn in place of the initials disc in the ready state, so the page
     * has ONE avatar and the photo and the initials cannot disagree (A-025). Web ignores it and draws the disc.
     */
    readonly avatar?: ReactNode;
}

/** The display-name sheet. */
export interface DisplayNameSheetProps {
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** The field's text. */
    readonly draft: string;
    readonly onDraftChange: (text: string) => void;
    /** Whether Save may fire (`canSaveDisplayName`). */
    readonly canSave: boolean;
    readonly saving: boolean;
    /** The save failed. */
    readonly failed: boolean;
    readonly onSave: () => void;
}

/** The sign-out row: an ink row named by its state, with the localized failure beneath it. */
export interface SignOutRowProps {
    /** The sign-out is in flight: the row says "Signing out…" and cannot be pressed again. */
    readonly busy: boolean;
    /** The last attempt failed: the localized alert shows and the row stays retryable. */
    readonly failed: boolean;
    readonly onPress: () => void;
}
