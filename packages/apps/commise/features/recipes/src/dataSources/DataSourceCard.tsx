'use client';

/**
 * @module @commise/features-recipes/dataSources — web Data sources CARD (render; plan R55, design §S16).
 *
 * One source a stored value cites: its heading, its full name and publisher, then edition, licence and credit as a
 * description list, a note when some of its values were converted (R54), and its website. Pure `props → JSX`; the
 * browser's own `<a href>` is the link adapter.
 *
 * ⛔ The credit renders word for word, in its own language (`lang`), and wraps anywhere, because two credits hold a
 * bare web address. It is never translated, re-cased or cut short: it is a licence term (CC BY 4.0 §3(a)(1)).
 */
import { useMessages } from '@commise/i18n/react';
import { surfaceToneClass } from '@commise/ui/surface-tone';
import { useId, type FC, type ReactNode } from 'react';

import { dataSourcesMessages } from './messages.js';
import { dataSourceCardModel, piecesAroundDates, type DataSourceCardProps, type DataSourceLink } from './model.js';

/** A link's box, and the box of a licence that is not a link: 12 px above and below one 20 px line is a 44 px target. */
const LINK_BOX = 'inline-block py-3 align-top';

/**
 * The house link form, plus the outbound-tab glyph a screen reader never reads.
 *
 * @componentKind render
 */
const ExternalLink: FC<{ readonly link: DataSourceLink; readonly children: ReactNode }> = ({ link, children }) => {
    const { opensInNewTab } = useMessages(dataSourcesMessages);

    return (
        <a
            href={link.href}
            target="_blank"
            // `noopener` denies the opened page a `window.opener` handle; `noreferrer` withholds this page's URL.
            rel="noopener noreferrer"
            // The name says where it goes AND that it opens a new tab (SC 3.2.5); the arrow is silent.
            aria-label={`${link.accessibleName} ${opensInNewTab}`}
            className={`${LINK_BOX} text-label text-action-text`}
        >
            {/* Underlined words, so the affordance is not carried by colour alone (SC 1.4.1); the arrow is not. */}
            <span className="underline decoration-current/45 underline-offset-4">{children}</span>
            {/* The no-break space keeps the arrow with the last word. */}
            <span aria-hidden="true">{'\u00a0↗'}</span>
        </a>
    );
};

/**
 * A text with each of its dates kept on one line. No character changes.
 *
 * @componentKind render
 */
const WithWholeDates: FC<{ readonly text: string }> = ({ text }) =>
    piecesAroundDates(text).map((piece) =>
        piece.isDate ? (
            <span key={piece.at} className="whitespace-nowrap">
                {piece.text}
            </span>
        ) : (
            piece.text
        ),
    );

/**
 * One term and its value (§9.2): the term stands above its value in a card narrower than 20rem, and beside it from
 * there, with more room from 36rem. The limits are `sourceCardLayoutOf`'s, in the units a text scale moves.
 *
 * @componentKind render
 */
const Entry: FC<{ readonly term: string; readonly className: string; readonly children: ReactNode }> = ({
    term,
    className,
    children,
}) => (
    <div
        className={`grid grid-cols-1 @min-[20rem]/source:grid-cols-[4rem_minmax(0,1fr)] @min-[20rem]/source:gap-x-3 @min-[36rem]/source:grid-cols-[5rem_minmax(0,1fr)] ${className}`}
    >
        <dt className="text-meta text-ink-muted">{term}</dt>
        {children}
    </div>
);

/** A value's text: the role, and room to wrap a long word. */
const VALUE = 'min-w-0 text-meta text-ink text-pretty';

/**
 * One cited source: its heading, names, edition, licence, credit, conversion note and website.
 *
 * @param props - The source, as the food service sends it.
 * @returns The card.
 * @componentKind render
 */
export const DataSourceCard: FC<DataSourceCardProps> = ({ source }) => {
    const messages = useMessages(dataSourcesMessages);
    const headingId = useId();
    const card = dataSourceCardModel(source, messages);

    return (
        // The section is the size container and has no padding: a container rule reads the inside width of the
        // container, so the painted box is its one child.
        <section aria-labelledby={headingId} className="@container/source">
            {/* The side padding is in px, so enlarged text does not take the width its words need. */}
            {/* `break-word`: a source's own long words must wrap at 320 px and 200% text (§S16, "everything wraps"). */}
            <div
                className={`${surfaceToneClass('paperRaised')} rounded-xl px-[20px] pt-5 pb-2 shadow-md ring-1 ring-raised-edge ring-inset [overflow-wrap:break-word] @min-[36rem]/source:px-7 @min-[36rem]/source:pt-6 @min-[36rem]/source:pb-3`}
            >
                <h2 id={headingId} className="text-section-title text-balance text-ink">
                    {source.publisher}
                </h2>
                <p className="mt-1 text-body text-ink">{source.name}</p>
                <dl className="mt-4">
                    <Entry term={messages.editionLabel} className="border-t border-line-divider py-3">
                        <dd className={VALUE}>
                            <WithWholeDates text={source.edition} />
                        </dd>
                    </Entry>
                    {/* No padding of its own: the link brings the height, and the term gets the top of it. */}
                    <Entry term={messages.licenceLabel} className="border-t border-line-divider [&>dt]:pt-3">
                        {/* Stacked, the value moves up by the link's padding, so it stands directly under the term. */}
                        <dd className={`${VALUE} -mt-3 @min-[20rem]/source:mt-0`}>
                            {card.licence === null ? (
                                <span className={LINK_BOX}>{source.licenceName}</span>
                            ) : (
                                <ExternalLink link={card.licence}>{source.licenceName}</ExternalLink>
                            )}
                        </dd>
                    </Entry>
                    <Entry
                        term={messages.creditLabel}
                        className="-mx-2 rounded-md bg-accent-tint px-2 py-3 @min-[36rem]/source:-mx-3 @min-[36rem]/source:px-3"
                    >
                        <dd className={VALUE}>
                            <p lang={source.attributionLanguage} className="[overflow-wrap:anywhere]">
                                <WithWholeDates text={source.attribution} />
                            </p>
                        </dd>
                    </Entry>
                </dl>
                {source.converted ? <p className="mt-3 text-meta text-ink-muted">{messages.convertedNote}</p> : null}
                {card.homepage !== null && (
                    <div className="mt-1 text-meta">
                        <ExternalLink link={card.homepage}>{messages.homepageLink}</ExternalLink>
                    </div>
                )}
            </div>
        </section>
    );
};
