/**
 * @module home/ResumeCardParts — the web parts of a Home cooking card (`specs/008-cooking-mode`, Home cards). Each draws
 * one thing; a card is these, nested by its orchestrator.
 *
 * The card is a CSS container, so the button and its glyph choose their short form from the card's own width, with no
 * measuring. The name's link covers the card; the button and the menu stand over it.
 *
 * @pattern Compound Component — the parts nest in the frame as plain children
 */
import { Button, buttonSurfaceClass } from '@commise/ui/button';
import { Icon } from '@commise/ui/icon';
import { RouteAction } from '@commise/ui/route-link';
import type { FC, ReactNode } from 'react';

import { TimerLine } from '../timerSection/TimerLine.js';
import type { ResumeTimerView } from './resumeTimerView.js';

/** Covers the card, and draws the focus ring round all of it. */
const STRETCH =
    'after:absolute after:inset-0 after:rounded-[1.25rem] after:content-[""] focus-visible:outline-none ' +
    'focus-visible:after:outline focus-visible:after:outline-[3px] focus-visible:after:outline-ink';

const NAME = 'font-display text-lg font-semibold leading-6 text-ink [overflow-wrap:anywhere]';
const STEP = 'text-body-sm text-ink-muted';

/** A link, or a button where there is no address, that goes where the card goes. */
export interface ResumeNavigation {
    readonly href: string | undefined;
    readonly onPress: () => void;
}

/**
 * @componentKind render
 */
export const ResumeCardFrame: FC<{ readonly children: ReactNode }> = ({ children }) => (
    <article className="relative flex h-full w-full flex-col rounded-[1.25rem] bg-paper p-[6px] pb-4 shadow-md ring-1 ring-inset ring-line-divider [container-type:inline-size]">
        {children}
    </article>
);

/**
 * Where the more-actions menu stands: over the photo's end corner.
 *
 * @componentKind render
 */
export const ResumeCardMenuSlot: FC<{ readonly children: ReactNode }> = ({ children }) => (
    <div className="absolute end-3.5 top-3.5 z-10">{children}</div>
);

/**
 * The photo's rounded box.
 *
 * @componentKind render
 */
export const ResumeCardPhoto: FC<{ readonly children: ReactNode }> = ({ children }) => (
    <div className="overflow-hidden rounded-[0.875rem]">{children}</div>
);

/**
 * The photo of a recipe that can be opened. The name's link covers it here, so the press is the link's.
 *
 * @componentKind render
 */
export const ResumeCardPressablePhoto: FC<{ readonly children: ReactNode; readonly onPress: () => void }> = ({
    children,
}) => <ResumeCardPhoto>{children}</ResumeCardPhoto>;

/**
 * The photo of a card that cannot name its recipe.
 *
 * @componentKind render
 */
export const ResumeCardNoPhoto: FC = () => (
    <div aria-hidden="true" className="flex h-32 items-center justify-center bg-surface-muted text-ink-muted">
        <Icon name="image" size={48} />
    </div>
);

/**
 * The card's name and step; the name goes to the recipe and covers the card.
 *
 * @componentKind render
 */
export const ResumeCardName: FC<ResumeNavigation & { readonly name: string; readonly step: string }> = ({
    name,
    step,
    href,
    onPress,
}) => (
    <div className="mx-[10px] mt-3">
        <h3 className={NAME}>
            <RouteAction
                onPress={onPress}
                {...(href === undefined ? {} : { href })}
                className={`text-start ${STRETCH}`}
            >
                {name}
            </RouteAction>
        </h3>
        <p className={STEP}>{step}</p>
    </div>
);

/**
 * The name's place while the recipe is read.
 *
 * @componentKind render
 */
export const ResumeCardPendingName: FC<ResumeNavigation & { readonly label: string; readonly step: string }> = ({
    label,
    step,
    href,
    onPress,
}) => (
    <div className="mx-[10px] mt-3">
        <h3 className="min-h-6">
            <RouteAction
                label={label}
                onPress={onPress}
                {...(href === undefined ? {} : { href })}
                className={`block w-full ${STRETCH}`}
            >
                <span aria-hidden="true" className="block h-6 w-44 max-w-full rounded-lg bg-surface-muted" />
            </RouteAction>
        </h3>
        <p className={STEP}>{step}</p>
    </div>
);

/**
 * The name and reason of a card whose recipe is gone.
 *
 * @componentKind render
 */
export const ResumeCardGone: FC<{ readonly name: string; readonly line: string }> = ({ name, line }) => (
    <div className="mx-[10px] mt-3">
        <h3 className={NAME}>{name}</h3>
        <p className={STEP}>{line}</p>
    </div>
);

/**
 * The timer that matters now: its time, its name, how many there are and the line that empties.
 *
 * @componentKind render
 */
export const ResumeCardTimer: FC<{ readonly timer: ResumeTimerView }> = ({ timer }) => (
    <div className="mx-[10px] mt-4 tabular-nums">
        <p className="sr-only">{timer.spoken}</p>
        <div aria-hidden="true" className="flex flex-wrap items-baseline gap-x-3.5">
            <span className={`text-figure-large ${timer.paused ? 'text-ink-muted' : 'text-ink'}`}>{timer.time}</span>
            <span className="min-w-0 flex-auto font-display text-lg font-semibold leading-6 text-ink [overflow-wrap:anywhere]">
                {timer.name}
                {timer.note === undefined ? null : (
                    <span className="font-sans text-base font-medium text-ink-muted"> {timer.note}</span>
                )}
            </span>
            {timer.count === undefined ? null : (
                <span className="ms-auto text-caption text-ink-muted">{timer.count}</span>
            )}
            <span className="mt-2 basis-full">
                <TimerLine fraction={timer.fraction} fill={timer.fill} />
            </span>
        </div>
    </div>
);

/**
 * The card's action row, held at its foot.
 *
 * @componentKind render
 */
export const ResumeCardFooter: FC<{ readonly children: ReactNode }> = ({ children }) => (
    <div className="relative z-10 mx-[10px] mt-auto flex flex-col items-stretch pt-4">{children}</div>
);

/**
 * "Continue cooking", or "Continue" on a card too narrow for it. The hidden words are hidden from a screen reader too,
 * and the accessible name is the host's.
 *
 * @componentKind render
 */
export const ResumeContinue: FC<
    ResumeNavigation & { readonly accessibilityLabel: string; readonly full: string; readonly short: string }
> = ({ accessibilityLabel, full, short, href, onPress }) => (
    <RouteAction
        label={accessibilityLabel}
        onPress={onPress}
        {...(href === undefined ? {} : { href })}
        className={`${buttonSurfaceClass('primary')} w-full`}
    >
        <span className="@[15rem]:hidden">{short}</span>
        <span className="hidden @[15rem]:inline">{full}</span>
        <span aria-hidden="true" className="hidden @[15rem]:inline-flex">
            <Icon name="chevronRight" size={20} />
        </span>
    </RouteAction>
);

/** The one button of an unavailable card. */
export interface ResumeEndProps {
    readonly full: string;
    readonly short: string;
    /** Only where `short` does not fit (D214). */
    readonly lastShort: string;
    /** What a screen reader hears while a short form shows. It holds its words (WCAG 2.5.3). */
    readonly shortSpoken: string;
    readonly focusRequested: boolean;
    readonly onFocusRequestHandled?: () => void;
    readonly onPress: () => void;
}

/**
 * "End this session", or "End session" where that does not fit the card (D213).
 *
 * @componentKind render
 */
export const ResumeEnd: FC<ResumeEndProps> = ({ full, short, lastShort, shortSpoken, ...button }) => (
    <Button variant="secondary" {...button}>
        <span className="@[20.125rem]:hidden">
            <span aria-hidden="true" className="hidden @[8.5rem]:inline">
                {short}
            </span>
            <span aria-hidden="true" className="@[8.5rem]:hidden">
                {lastShort}
            </span>
            <span className="sr-only">{shortSpoken}</span>
        </span>
        <span className="hidden @[20.125rem]:inline">{full}</span>
    </Button>
);
