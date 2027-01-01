/**
 * @module tokens/tokenUsage — what each token is FOR, in a sentence, for the Design System artifact.
 *
 * @pattern Registry — closed records keyed by `@commise/ui`'s own role names. A role added there without a note
 * here fails the typecheck, so the published system cannot gain an undocumented colour or type style.
 *
 * Notes state the job, not a measurement. A contrast ratio written here would go stale the day a colour moved.
 */
import type { palette, role } from '@commise/ui/colors';
import type { spacing } from '@commise/ui/scale';
import type { TypeRole } from '@commise/ui/tokens/typography';

/** A colour role's name, taken from the product. */
type Role = keyof typeof role;

/** A palette tone the artifact lists as a brand tone. The rest are reachable only through a role. */
export type BrandTone = Exclude<keyof typeof palette, 'slate' | 'mist' | 'pearl' | 'cloud' | 'pewter'>;

/** The group a type style is filed under. */
export type TypeGroupName = 'Display' | 'Headings' | 'Text';

/** What the artifact says about one type role. */
export interface TypeRoleDoc {
    readonly group: TypeGroupName;
    readonly usage: string;
}

/** What each colour role is for. */
export const ROLE_USAGE: Readonly<Record<Role, string>> = {
    canvas: 'Page background.',
    paper: 'Cards and panels on the page.',
    paperRaised: 'A surface lifted above paper.',
    paperOverlay: 'Sheets, menus and dialogs.',
    surfaceMuted: 'Quiet wells and grouped rows.',
    ink: 'Primary text. Never alpha-dimmed.',
    inkMuted: 'Secondary text.',
    lineControl: 'Edge of an input, chip or secondary button.',
    lineDivider: 'Hairline dividers only. Never text, never a control edge.',
    action: 'Fill of the one primary call to action. Carries a white label.',
    actionText: 'Storm blue used as text or an icon on a light surface.',
    actionPressed: 'Pressed end of the action fill.',
    onAction: 'Label on an action fill.',
    selectedFill: 'Fill of a selected chip or row.',
    selectedEdge: 'Edge of a selected chip or row.',
    hereBar: 'Marks the current place in navigation.',
    focusRing: 'Keyboard focus ring.',
    rating: 'Filled star. A graphic, never text.',
    attention: 'Caution text.',
    attentionTint: 'Caution surface under ink or attention text.',
    accentTint: 'Fill of the credit row on a data source card.',
    raisedEdge: 'Edge of a raised card. The card colour in light, visible in dark.',
    danger: 'Destructive fill. Carries a white label.',
    dangerPressed: 'Pressed end of the destructive fill. Carries the same label as the fill.',
    dangerText: 'Error copy and destructive labels.',
    inverse: 'Surface that flips the theme, such as a toast.',
    inverseInk: 'Text on inverse.',
    inverseAction: 'Action colour on inverse.',
    photoChip: 'Chip floating over a photo.',
    scrim: 'Backdrop behind a modal.',
    readingGround: "Ground of cooking mode's step and its fade.",
    paperCalm: 'Ground of the coming steps in cooking mode.',
    inkSoft: 'Text of the next step in cooking mode.',
    lineRule: 'Divider under a step when no timer runs. Never text.',
    actionSoft: 'Quiet fill of the Start timer button.',
    onActionSoft: 'Label on the quiet action fills.',
    chipFill: "Fill of cooking mode's header pills.",
    backFill: 'Fill of the Back button in cooking mode.',
    progressFill: "Filled part of a timer's progress line.",
    progressTrack: "Track of a timer's progress line.",
    ringing: 'Ground of a timer that is done, sounding or not. Amber means nothing else.',
    onRinging: 'Words, icons and the bell and Stop fill on the ringing ground.',
    onRingingFill: 'Label on the Stop fill of a ringing timer.',
    ringingButton: 'Ground of the other button on the ringing ground.',
};

/** What the colour tokens that are not roles are for. */
export const EXTRA_COLOR_USAGE = {
    bar: 'Translucent top and bottom bars.',
    proFill: 'Pro badge fill.',
    proInk: 'Label on the Pro badge.',
    cover: 'Tinted recipe-cover ground behind a placeholder.',
} as const;

/** What each brand tone is for. */
export const BRAND_USAGE: Readonly<Record<BrandTone, string>> = {
    steel: 'Brand storm blue. Accent, fill, border.',
    'steel-light': 'Light storm blue. Accent only, never a fill under white text.',
    'ocean-dark': 'Dark storm blue for the pressed fill and text on light surfaces.',
    cream: 'Pale cream fill. Carries a charcoal label.',
    sky: 'Pale blue fill. Carries a charcoal label.',
    fog: 'Cool mist-grey page tone.',
    charcoal: 'Deep ink.',
    snow: 'Pure white for raised surfaces and the label on a filled control.',
    success: 'Positive state fill.',
    warning: 'Caution fill. Not text.',
    'warning-dark': 'Caution text.',
    error: 'Destructive fill.',
    'error-dark': 'Error text.',
};

/** Group and usage of each type role. `figureInline` takes the size of its line, so it has a note but no style. */
export const TYPE_ROLE_DOC: Readonly<Record<TypeRole, TypeRoleDoc>> = {
    largeTitle: { group: 'Display', usage: 'Page title. Its size follows the width of the page.' },
    barTitle: { group: 'Headings', usage: 'Top bar title.' },
    sectionTitle: { group: 'Headings', usage: 'Section title.' },
    cardTitle: { group: 'Headings', usage: 'Card title.' },
    body: { group: 'Text', usage: 'Default text.' },
    readingBody: { group: 'Text', usage: 'Long-form recipe method text.' },
    readingLarge: { group: 'Text', usage: "The cooking focus line: one instruction, read at arm's length." },
    meta: { group: 'Text', usage: 'Metadata line.' },
    list: { group: 'Text', usage: 'A line in a list, such as an ingredient.' },
    label: { group: 'Text', usage: 'Control label.' },
    caption: { group: 'Text', usage: 'Caption.' },
    figureInline: { group: 'Text', usage: 'A number inside a line, set in tabular figures.' },
    figureStat: { group: 'Text', usage: 'Statistic figure.' },
    figureLarge: { group: 'Text', usage: 'The time in a timer row, set in tabular figures.' },
    stepText: { group: 'Display', usage: "Cooking mode's current step, read at arm's length." },
    timerFigure: { group: 'Display', usage: "Cooking mode's countdown, set in tabular figures." },
    timerName: { group: 'Display', usage: "A timer's name in cooking mode." },
    stepLabel: { group: 'Display', usage: 'The label over a coming step in cooking mode.' },
    timerNameNarrow: { group: 'Display', usage: "A timer's name in cooking mode on a narrow page." },
    bodyStrong: { group: 'Text', usage: 'Body text that a cooking timer stresses: a name, or what a tap does.' },
};

/** The groups, in the order the artifact lists them. */
export const TYPE_GROUP_ORDER: readonly TypeGroupName[] = ['Display', 'Headings', 'Text'];

/** A scale's notes: one for every step, and the steps that say something more. */
export interface ScaleUsage<Step extends string> {
    readonly fallback: string;
    readonly byStep: Readonly<Partial<Record<Step, string>>>;
}

/** What the spacing steps are for. */
export const SPACING_USAGE: ScaleUsage<`${keyof typeof spacing}`> = {
    fallback: '4px-base step.',
    byStep: { '4': 'Group gap and card padding.' },
};

/** What the radius steps are for. */
export const RADIUS_USAGE: ScaleUsage<'full'> = {
    fallback: 'Corner radius step.',
    byStep: { full: 'Pills, chips and the FAB. Only pressable controls are pills.' },
};

/** What the shadow steps are for. */
export const SHADOW_USAGE: ScaleUsage<'glow'> = {
    fallback: 'Elevation step.',
    byStep: { glow: 'Seafoam halo.' },
};
