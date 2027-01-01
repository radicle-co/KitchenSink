/**
 * @module sectionView — what the timer section is: nothing, the closed bar, or the open section (R10, R11, R24, R50).
 *
 * @pattern Presentation Model — a discriminated union the element factory switches over
 */
import { fillTemplate, pluralOf } from '@commise/i18n';
import type { Labels } from '@commise/ui/label-fit';
import { isWaitingForCook, timeLeftFraction, timeLeftMs, timerOrder } from '@kitchensink/cooking-core';
import type { ActiveTimer, EndedAwayTimer, PausedTimer, RingingTimer, RunningTimer } from '@kitchensink/cooking-core';

import { timerIdentityOf, trayRows } from './trayRows.js';
import type { TimerIdentity, TrayRow, TrayRowsInput } from './trayRows.js';
import { agoText, spokenTimeLeft, timeText } from './timeText.js';

/** The count of timers, shown only for two or more. */
interface TimerCount {
    readonly n: number;
    readonly words: string;
}

/** What every closed bar holds. */
interface BarBase {
    readonly count: TimerCount | undefined;
    readonly spoken: string;
}

/** One line of a done or ringing bar: `inline` is `before` and then the action. */
export interface BarLine {
    readonly before: string | undefined;
    readonly inline: string;
}

/** The closed bar. */
export type SectionBar = BarBase &
    (
        | {
              readonly kind: 'counting';
              readonly time: string;
              readonly name: Labels;
              readonly fraction: number;
              readonly pausedWord: string | undefined;
          }
        | {
              /** `done`: ended and not sounding. `ringing`: sounding. */
              readonly kind: 'done' | 'ringing';
              /** All names joined; one timer of this recipe has "Step n" as its second form. */
              readonly name: Labels;
              /** "2 timers", for two or more waiting: it stands for names that do not fit. */
              readonly waiting: string | undefined;
              readonly doneWord: string;
              /** The action on a row of its own. */
              readonly action: string;
              /** The line with the action, without and with how long ago. */
              readonly lines: { readonly plain: BarLine; readonly withAgo: BarLine };
              /** What stands before the action, then "Silence"; only while ringing. */
              readonly shortLine: string | undefined;
          }
    );

/** The timer section. */
export type TimerSectionView =
    | { readonly kind: 'none' }
    | { readonly kind: 'closed'; readonly bar: SectionBar }
    | { readonly kind: 'open'; readonly heading: string; readonly rows: readonly TrayRow[] };

/** What the section is made from. */
export interface SectionViewInput extends TrayRowsInput {
    readonly open: boolean;
    /** The word for a press: "tap" or "click". */
    readonly press: 'tap' | 'click';
}

/** A timer's name, then "Step {n}" for where the name does not fit. */
function labelsOf(who: TimerIdentity, { cooking }: SectionViewInput): Labels {
    return who.isFallback ? [who.name] : [who.name, fillTemplate(cooking.timer.stepLabel, { n: who.step.number })];
}

/** The count, for two timers or more. */
function countOf({ state, copy, locale }: SectionViewInput): TimerCount | undefined {
    const n = state.timers.length;

    return n < 2 ? undefined : { n, words: pluralOf(copy.bar.count, n, locale) };
}

/** The bar while a timer waits for the cook: it leads over every running timer. */
function doneBar(
    waiting: readonly [RingingTimer | EndedAwayTimer, ...(RingingTimer | EndedAwayTimer)[]],
    input: SectionViewInput,
): SectionBar {
    const { copy, press, nowMs } = input;
    const ringing = waiting.find((timer) => timer.kind === 'ringing');
    const lead = ringing ?? waiting[0];
    const who = timerIdentityOf(lead, input);
    const all = waiting.map((timer) => timerIdentityOf(timer, input));
    const count = countOf(input);
    const since = agoText(nowMs - lead.endedAt, copy.ago);
    const names = new Intl.ListFormat(input.locale, { type: 'unit', style: 'short' }).format(
        all.map(({ name }) => name),
    );
    const several = waiting.length > 1;
    const together =
        ringing === undefined
            ? fillTemplate(copy.bar.ended, { names, ago: since ?? copy.bar.justNow })
            : fillTemplate(copy.bar.ringing, { names });
    // With another recipe among several, each name is said with its own recipe after it.
    const said =
        several && all.some(({ recipe }) => recipe !== undefined)
            ? [
                  ...all.flatMap(({ name, recipe }) => [fillTemplate(copy.bar.ringing, { names: name }), recipe]),
                  ringing === undefined ? (since ?? copy.bar.justNow) : undefined,
              ]
            : [together, several ? undefined : who.recipe];
    const last = ringing === undefined ? copy.bar.open : copy.bar.silenceAndOpen;
    const action = ringing === undefined ? copy.bar.tapToOpen[press] : copy.bar.tapToSilence[press];
    // What stands before the action: "done", then the "ago", for several; the "ago", then the other recipe, for one.
    const opening = several ? copy.bar.done : who.recipe;
    const ago = since ?? copy.bar.justNow;
    const line = (before: string | undefined): BarLine => ({
        before,
        inline: sentences([before, action], copy),
    });

    return {
        kind: ringing === undefined ? 'done' : 'ringing',
        name: several || who.recipe !== undefined ? [names] : labelsOf(who, input),
        doneWord: copy.bar.done,
        action,
        lines: {
            plain: line(opening),
            withAgo: line(sentences(several ? [opening, ago] : [ago, opening], copy)),
        },
        shortLine: ringing === undefined ? undefined : sentences([opening, copy.bar.silence], copy),
        count,
        waiting: several ? pluralOf(copy.bar.count, waiting.length, input.locale) : undefined,
        spoken: spokenBar([copy.bar.timers, ...said, count?.words, last], copy),
    };
}

/** The running or paused bar. */
function countingBar(lead: RunningTimer | PausedTimer, input: SectionViewInput): SectionBar {
    const { nowMs, copy, cooking, locale, state } = input;
    const who = timerIdentityOf(lead, input);
    const left = timeLeftMs(lead, nowMs);
    const running = state.timers.filter((timer) => timer.kind === 'running').length;
    const template = lead.kind === 'paused' ? copy.bar.countingPaused : copy.bar.counting;

    return {
        kind: 'counting',
        time: timeText(left, cooking.duration),
        name:
            who.recipe === undefined
                ? labelsOf(who, input)
                : [fillTemplate(copy.bar.nameWithRecipe, { name: who.name, recipe: who.recipe }), who.name],
        fraction: timeLeftFraction(lead, nowMs),
        pausedWord: lead.kind === 'paused' ? copy.bar.paused : undefined,
        count: countOf(input),
        spoken: spokenBar(
            [
                copy.bar.timers,
                fillTemplate(template, {
                    name: who.name,
                    remaining: spokenTimeLeft(left, cooking.duration, locale),
                }),
                who.recipe,
                running < 2 ? undefined : fillTemplate(copy.bar.running, { count: running }),
                copy.bar.open,
            ],
            copy,
        ),
    };
}

/** The parts that are there, one sentence after another. */
function sentences(parts: readonly (string | undefined)[], { bar }: SectionViewInput['copy']): string {
    return parts
        .filter((part) => part !== undefined)
        .reduce((first, next) => (first === '' ? next : fillTemplate(bar.sentences, { first, next })), '');
}

/** What the closed bar says aloud. */
function spokenBar(parts: readonly (string | undefined)[], copy: SectionViewInput['copy']): string {
    return fillTemplate(copy.bar.lastSentence, { words: sentences(parts, copy) });
}

/** The running timer that rings next, else the timer paused last. */
function leadOf(live: readonly ActiveTimer[]): RunningTimer | PausedTimer | undefined {
    const running = live.filter((timer): timer is RunningTimer => timer.kind === 'running');
    const paused = live.filter((timer): timer is PausedTimer => timer.kind === 'paused');

    running.sort((a, b) => a.endsAt - b.endsAt);
    paused.sort((a, b) => b.pausedAt - a.pausedAt);

    return running.at(0) ?? paused.at(0);
}

/**
 * The timer section.
 *
 * @param input - The timer state, whether the section is open, the recipes, the clock and the copy.
 * @returns Nothing, the closed bar, or the open section with its rows. Pure.
 */
export function sectionView(input: SectionViewInput): TimerSectionView {
    const { state, open, copy, locale } = input;

    if (open) {
        const rows = trayRows(input);
        const n = state.timers.length;

        return rows.length === 0
            ? { kind: 'none' }
            : { kind: 'open', heading: n === 0 ? copy.tray.none : pluralOf(copy.bar.count, n, locale), rows };
    }

    const waiting = timerOrder(state).flatMap((entry) =>
        entry.kind === 'live' && isWaitingForCook(entry.timer) ? [entry.timer] : [],
    );
    const first = waiting.at(0);

    if (first !== undefined) {
        return { kind: 'closed', bar: doneBar([first, ...waiting.slice(1)], input) };
    }

    const lead = leadOf(state.timers);

    return lead === undefined ? { kind: 'none' } : { kind: 'closed', bar: countingBar(lead, input) };
}
