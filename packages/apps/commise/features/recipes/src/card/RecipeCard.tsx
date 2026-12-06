'use client';

/**
 * @module @commise/features-recipes/card — the web recipe card: one data shape, three variants
 * (`docs/design/uiOverhaul/buildSpec.md` §4.1).
 *
 * - **grid** — a 4:3 cover with its chips, then the title, the meta line (time · difficulty · rating · calories) and
 *   the timestamp. It is a SUBGRID four rows tall, so in a library or Home grid every card's rows line up with its
 *   neighbours' and an empty row keeps its track.
 * - **row** — the list view: an 80 × 80 cover, the title on up to two lines, the same meta line and a status line.
 *
 * No variant shows servings, cuisine, the tags, the version, a cover time chip or a difficulty badge (designer ruling
 * 2026-11-02, `docs/design/uiRefreshWorkshop5/nativeBoards/designAnswers.md`); difficulty is a plain word in the meta line.
 * - **compact** — Home below a 960 container: the cover with its chips, then the title.
 *
 * The variant is decided by `cardVariantOf` in the orchestration layer and handed in; selecting an arrangement of one
 * data shape is display derivation, which a render component may do (§11.1). A custom arrangement of the
 * `RecipeCard.*` parts (`children`) still works for the surfaces that compose their own.
 *
 * The whole card is ONE link (or, with no `href`, one button) named by the title, stretched over the card by a
 * pseudo-element, so nothing is nested inside it. The surface is a level-1 card — `paper`, a `lineDivider` hairline,
 * `shadow-sm`, `shadow-md` on hover with a fine pointer — and never glass (owner ruling D12). Every colour is a role, so
 * the card follows the browser's scheme (D15).
 *
 * The rules the parts draw are decided in `./recipeCardView.ts`, shared with the native leaf: an absent difficulty
 * renders nothing; PRO follows the materialized flag; a draft's status replaces its visibility;
 * an unrated recipe says so.
 *
 * @pattern Compound Component — a Root carrying the view in context, and parts each surface arranges
 * @pattern Registry — the variant's default arrangement, keyed by the closed variant union
 */
import { Icon } from '@commise/ui/icon';
import { RecipeCover } from '@commise/ui/recipe-cover';
import { isModifiedClick } from '@commise/ui/route-link';
import { STATUS_GLYPH, StatusBadge } from '@commise/ui/status-badge';
import { FOCUS_RING_CLASS } from '@commise/ui/focus-ring';
import { createContext, useContext, type CSSProperties, type FC, type ReactNode } from 'react';

import { GRID_CELL_CLASS, ROW_TEXT_COLUMN_CLASS, ROW_THUMBNAIL_CLASS, ROW_WRAP_CLASS } from './cardGridClass.js';
import type { CardVariant } from './cardVariant.js';
import { COVER_CHIP_INSET, COVER_CHIP_PADDING } from './coverChip.js';
import { MetaLine } from './metaLine.js';
import { unbreakable } from './metaRun.js';
import {
    RecipeCardNutritionContext,
    RecipeCardViewContext,
    useCardView,
    type RecipeCardProps,
} from './recipeCardContext.js';
import type { RecipeCardView } from './recipeCardView.js';
import { useRecipeCardView } from './useRecipeCardView.js';

/**
 * A badge line (and the status chip): an item that does not fit moves to a second line, which the fixed height hides,
 * so items drop from the END (§4.1 "Items drop from the end"). The meta line is not one: it wraps (`TEXT_LINE`).
 */
const ONE_LINE = 'flex flex-wrap content-start items-center gap-x-1 overflow-hidden';

/**
 * The meta line: one run of text that wraps like text, with no fixed height, no clip and no truncation, so no part with
 * data is ever hidden (UI Designer ruling, 2026-11-03).
 */
const TEXT_LINE = 'text-meta text-ink-muted';

/**
 * A one-line row that holds a badge: exactly the badge's own height (its 24 px floor, or its caption line plus its
 * `py-0.5` and two 1 px edges, which grow with the root text size), so the box hides a wrapped item and not the badge's
 * last pixels. It is a caption row, so its `lh` is the badge's line. The `2px` is the neutral tone's two edges (PRO and
 * attention have none, so theirs is 2 px of harmless slack). `lh` needs Safari 16.4 and Firefox 120. The badge's own
 * height belongs in `@commise/ui/status-badge`, as native's is in `badge-box` (follow-up).
 */
const BADGE_LINE = `${ONE_LINE} h-[max(1.5rem,calc(1lh+0.25rem+2px))] text-caption`;

/**
 * The status chip (designer ruling 2026-11-03, reversing W-08's half-cover cap): it takes its content width, up to the
 * row it sits in, and its word never truncates. Its content is the word, then the glyph, in a row drawn right to left
 * that is exactly one line and clips what wraps, so a chip wider than the cover drops the GLYPH and keeps the word.
 */
const STATUS_CHIP =
    'inline-flex h-[max(1.5rem,1lh)] max-w-full flex-row-reverse flex-wrap content-start items-center gap-x-1 overflow-hidden rounded-sm bg-photo-chip text-caption font-medium leading-[max(1.5rem,1lh)] text-ink';

/** The row the status chip and PRO share, placed by the same insets the native card and the fit harness use. */
const COVER_TOP_STYLE: CSSProperties = { top: COVER_CHIP_INSET, left: COVER_CHIP_INSET, right: COVER_CHIP_INSET };

/** The status chip's padding, from `coverChip.ts`, so the number is stated once. */
const STATUS_CHIP_STYLE: CSSProperties = { paddingLeft: COVER_CHIP_PADDING, paddingRight: COVER_CHIP_PADDING };

/** The cover: the photo or its monogram, with the status chip and PRO over it. */
const CardCover: FC<{ readonly aspect?: '4:3' | '1:1'; readonly chips?: 'all' | 'pro' }> = ({
    aspect = '4:3',
    chips = 'all',
}) => {
    const { recipe, cover } = useCardView();

    return (
        <div
            className={`relative overflow-hidden ${aspect === '4:3' ? 'rounded-t-md' : `${ROW_THUMBNAIL_CLASS} rounded-md`}`}
        >
            <RecipeCover
                recipeId={recipe.id}
                title={recipe.title}
                aspect={aspect}
                {...(recipe.coverPhotoUrl === undefined ? {} : { photoUrl: recipe.coverPhotoUrl })}
            />
            {chips === 'all'
                ? (cover.status !== undefined || cover.pro !== undefined) && (
                      // One wrapping row: a second chip that does not fit moves whole to the next line.
                      <div
                          className="absolute flex flex-wrap items-start justify-between gap-1"
                          style={COVER_TOP_STYLE}
                      >
                          {cover.status !== undefined && (
                              <span className={STATUS_CHIP} style={STATUS_CHIP_STYLE}>
                                  <span>{cover.status.text}</span>
                                  <Icon name={STATUS_GLYPH[cover.status.status]} size={16} />
                              </span>
                          )}
                          {cover.pro !== undefined && (
                              <span aria-label={cover.pro.label}>
                                  <StatusBadge status="pro">{cover.pro.text}</StatusBadge>
                              </span>
                          )}
                      </div>
                  )
                : cover.pro !== undefined && (
                      <span aria-label={cover.pro.label} className="absolute end-1 top-1">
                          <StatusBadge status="pro">{cover.pro.text}</StatusBadge>
                      </span>
                  )}
        </div>
    );
};

/** What the title's link does: navigate by `href` with `onSelect` taking a plain click, or report by button. */
interface CardActivation {
    readonly href?: string;
    readonly onSelect?: (id: string) => void;
}

/**
 * The heading level of the title, from the surface that knows where it sits in the page's outline. Module-private, and
 * the Root always provides it, because its `headingLevel` prop is required.
 */
const HeadingLevelContext = createContext<2 | 3 | undefined>(undefined);

/**
 * The card's one control, present when the card is actionable. Module-private: only the title reads it, so it is not a
 * third exported context.
 */
const CardActivationContext = createContext<CardActivation | undefined>(undefined);

/** The title, carrying the card's one control when the card is actionable. */
const CardTitle: FC = () => {
    const { recipe, badges } = useCardView();
    const activation = useContext(CardActivationContext);
    const level = useContext(HeadingLevelContext);
    const Heading = level === 2 ? 'h2' : 'h3';
    const stretch = 'after:absolute after:inset-0 after:content-[""] focus-visible:outline-none';

    let content: ReactNode = recipe.title;
    // The status after the title, hidden from sight: the name reads "<title>, <word>" and the visible title starts it.
    const suffix = badges.nameSuffix;
    const named = (
        <>
            {recipe.title}
            {suffix === '' ? null : <span className="sr-only">{suffix}</span>}
        </>
    );

    if (activation?.href !== undefined) {
        const { href, onSelect } = activation;

        content = (
            <a
                href={href}
                className={stretch}
                onClick={(event) => {
                    if (onSelect !== undefined && !isModifiedClick(event)) {
                        event.preventDefault();
                        onSelect(recipe.id);
                    }
                }}
            >
                {named}
            </a>
        );
    } else if (activation?.onSelect !== undefined) {
        const { onSelect } = activation;

        content = (
            <button type="button" className={`text-start ${stretch}`} onClick={() => onSelect(recipe.id)}>
                {named}
            </button>
        );
    }

    return <Heading className="line-clamp-2 text-card-title text-ink">{content}</Heading>;
};

/** The rating as the run's part: "No ratings yet", or the star with the figure ("★ 4.8 (12)"), named as one unit. */
const ratingPartOf = (rating: RecipeCardView['rating']): ReactNode =>
    rating.kind === 'unrated' ? (
        rating.text
    ) : (
        <span role="img" aria-label={rating.label} className="tabular-nums lining-nums">
            <span aria-hidden="true" className="text-rating">
                ★
            </span>
            {'\u00A0'}
            {unbreakable(rating.short)}
        </span>
    );

/** The time as the run's part, absent when the recipe has none. */
const timePartOf = (duration: string | undefined): ReactNode =>
    duration === undefined ? undefined : <span className="tabular-nums lining-nums">{unbreakable(duration)}</span>;

/** The paragraph the meta run sits in. */
const MetaParagraph: FC<{ readonly children: ReactNode }> = ({ children }) => <p className={TEXT_LINE}>{children}</p>;

/**
 * The meta line of the grid card and the list row: ONE run of text, time · difficulty · rating · calories, each only when
 * present (UI Designer ruling, 2026-11-03). It wraps like text, with no clip and no truncation.
 */
const CardMeta: FC = () => {
    const { meta, rating } = useCardView();

    return (
        <MetaLine Frame={MetaParagraph} parts={[timePartOf(meta.duration), meta.difficulty, ratingPartOf(rating)]} />
    );
};

/** The compact tile's brief run (Home, a collection's members): time, then calories. */
const CardBriefMeta: FC = () => {
    const { meta } = useCardView();

    return <MetaLine Frame={MetaParagraph} parts={[timePartOf(meta.duration)]} />;
};

/** The status: Draft, Private or Public as the design-system badge, then the timestamp. */
const CardBadges: FC = () => {
    const { badges } = useCardView();

    return (
        <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={badges.status.status}>{badges.status.text}</StatusBadge>
            <span className="text-caption text-ink-muted">{badges.timestamp}</span>
        </div>
    );
};

/** The timestamp. */
const CardFooter: FC = () => {
    const { badges } = useCardView();

    return <p className="truncate text-caption text-ink-muted">{badges.timestamp}</p>;
};

/**
 * Row line 3: the Draft, Hidden or Private badge, and the timestamp at the end. A public recipe shows no status mark, and a glyph
 * alone is never a status (UI Designer ruling, 2026-11-03).
 */
const RowStatus: FC = () => {
    const { badges } = useCardView();

    if (badges.status.status === 'public') {
        // No badge to protect, so no clipping one-line box: a timestamp wider than the column (320 px at 200 percent) wraps
        // whole instead of being cut, and the row grows by a line rather than hiding half of it.
        return (
            <div className="flex">
                <span className="ms-auto text-caption text-ink-muted">{badges.timestamp}</span>
            </div>
        );
    }

    return (
        <div className={BADGE_LINE}>
            {/* Never shrinks, so its word is not broken inside it and the one-line box hides nothing of it. */}
            <span className="flex shrink-0">
                <StatusBadge status={badges.status.status}>{badges.status.text}</StatusBadge>
            </span>
            {/* Last, so it is the first to drop, whole, when the line runs out of room: a flex line breaks on an item's whole width, so one that does not fit moves to the second line, which the box hides. */}
            <span className="ms-auto ps-2 text-caption text-ink-muted">{badges.timestamp}</span>
        </div>
    );
};

/** What a variant's arrangement may be handed beyond the recipe. */
interface ArrangementSlots {
    readonly footer?: ReactNode;
    readonly note?: ReactNode;
    readonly trailing?: ReactNode;
    readonly showEdited?: boolean;
    readonly fullMeta?: boolean;
}

/**
 * A surface's own controls, lifted above the title link's stretched hit area (`z-10` on a positioned box), so a press
 * lands on the control and not on the card behind it.
 */
const SlotBox: FC<{
    readonly kind: 'footer' | 'trailing';
    readonly className: string;
    readonly children: ReactNode;
}> = ({ kind, className, children }) => (
    <div {...{ [`data-card-${kind}`]: '' }} className={`relative z-10 ${className}`}>
        {children}
    </div>
);

/** The full card's four rows, in the order the grid's subgrid aligns. */
const GridArrangement: FC<ArrangementSlots> = ({ footer }) => (
    <>
        <CardCover />
        <div className="px-4 pt-3">
            <CardTitle />
        </div>
        {/* The card's container for the star collapse lives HERE, not on the article: a container is layout-contained,
            and layout containment turns a subgrid back into a standalone grid, which would unalign the rows. The row is
            the card's width less its 2 × 16 px padding, so 13 rem here is the 240 px card of `homeCardsA.md` §3. */}
        <div className="@container/card px-4 pt-2">
            <CardMeta />
        </div>
        {footer === undefined ? (
            <div className="px-4 pb-4 pt-1">
                <CardFooter />
            </div>
        ) : (
            <SlotBox kind="footer" className="px-4 pb-4 pt-1">
                {footer}
            </SlotBox>
        )}
    </>
);

/** The list row: the thumbnail, then the title and two lines, a note, and a control at the end. */
const RowArrangement: FC<ArrangementSlots> = ({ note, trailing }) => (
    <div className="flex min-h-24 gap-3 p-3">
        {/* The wrap lives on this box alone, so a trailing control stays at the top end beside the thumbnail. The text
            column keeps 7em (never more than the row), and drops below the thumbnail only when that does not fit. */}
        <div className={ROW_WRAP_CLASS}>
            <CardCover aspect="1:1" chips="pro" />
            <div className={`${ROW_TEXT_COLUMN_CLASS} gap-1`}>
                <CardTitle />
                <CardMeta />
                <RowStatus />
                {note === undefined ? null : <p className="text-caption text-ink-muted">{note}</p>}
            </div>
        </div>
        {trailing === undefined ? null : (
            <SlotBox kind="trailing" className="-my-1 -me-1 flex shrink-0 items-start">
                {trailing}
            </SlotBox>
        )}
    </div>
);

/**
 * The compact card: the cover with its chips, then the title, the meta line (brief: time, calories; the whole line when the
 * surface asks with `fullMeta`), the own-recipe footer when the surface asks for it (`showEdited`) and its own footer, if
 * there is one.
 */
const CompactArrangement: FC<ArrangementSlots> = ({ footer, showEdited, fullMeta }) => (
    <>
        <CardCover />
        <div className="p-3">
            <CardTitle />
            {fullMeta === true ? <CardMeta /> : <CardBriefMeta />}
            {footer === undefined && showEdited === true ? <CardFooter /> : null}
        </div>
        {footer === undefined ? null : (
            <SlotBox kind="footer" className="px-3 pb-3">
                {footer}
            </SlotBox>
        )}
    </>
);

/**
 * The default arrangement of each variant: a Registry keyed by the closed variant union, so a variant without an
 * arrangement does not compile.
 */
const ARRANGEMENT: Readonly<Record<CardVariant, FC<ArrangementSlots>>> = {
    grid: GridArrangement,
    row: RowArrangement,
    compact: CompactArrangement,
};

/** The shell each variant sits in. The grid card is a subgrid so its rows align with its neighbours'. */
const SHELL_CLASS: Readonly<Record<CardVariant | 'custom', string>> = {
    grid: GRID_CELL_CLASS,
    row: '',
    compact: 'flex flex-col',
    custom: 'flex flex-col',
};

/**
 * The activation, with absent members omitted rather than set to `undefined` (`exactOptionalPropertyTypes`). Pure.
 *
 * @param href - Where the card leads, if it is a link.
 * @param onSelect - The selection callback, if any.
 * @returns The activation.
 */
function activationOf(href: string | undefined, onSelect: ((id: string) => void) | undefined): CardActivation {
    return { ...(href === undefined ? {} : { href }), ...(onSelect === undefined ? {} : { onSelect }) };
}

const RecipeCardRoot: FC<RecipeCardProps> = (props) => {
    const { recipe, onSelect, href, nutrition = null, headingLevel } = props;
    const view = useRecipeCardView(recipe);
    const Arrangement = props.variant === undefined ? null : ARRANGEMENT[props.variant];
    const actionable = onSelect !== undefined || href !== undefined;
    const variant = props.variant ?? 'custom';

    return (
        <RecipeCardViewContext.Provider value={view}>
            <RecipeCardNutritionContext.Provider value={nutrition}>
                <CardActivationContext.Provider value={actionable ? activationOf(href, onSelect) : undefined}>
                    <HeadingLevelContext.Provider value={headingLevel}>
                        <article
                            aria-label={recipe.title}
                            data-card-variant={variant}
                            className={`relative h-full rounded-md border border-line-divider bg-paper text-start shadow-sm transition-shadow motion-reduce:transition-none ${
                                actionable
                                    ? `${FOCUS_RING_CLASS.within} pointer-fine:hover:shadow-md active:scale-[0.98] motion-reduce:active:scale-100`
                                    : ''
                            } ${SHELL_CLASS[variant]}`}
                        >
                            {Arrangement === null ? (
                                props.children
                            ) : (
                                <Arrangement
                                    footer={props.footer}
                                    note={props.note}
                                    trailing={props.trailing}
                                    showEdited={props.showEdited}
                                    fullMeta={props.fullMeta}
                                />
                            )}
                        </article>
                    </HeadingLevelContext.Provider>
                </CardActivationContext.Provider>
            </RecipeCardNutritionContext.Provider>
        </RecipeCardViewContext.Provider>
    );
};

/** The compound card: `<RecipeCard>` plus its parts. */
// PLATFORM-FORK: the compound's part names are the public contract both leaves must expose identically, so a
// surface's custom arrangement works on either platform.
export const RecipeCard = Object.assign(RecipeCardRoot, {
    Cover: CardCover,
    Title: CardTitle,
    Meta: CardMeta,
    Badges: CardBadges,
});
