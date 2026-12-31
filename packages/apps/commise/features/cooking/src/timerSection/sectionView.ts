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
export interface TimerCount {
    readonly n: number;
    readonly words: string;
}

/** What every closed bar holds. */
interface BarBase {
    readonly count: TimerCount | undefined;
    /** The other recipe's name; `undefined` for this recipe. */
    readonly spoken: string;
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
              /** A timer of another recipe has one form; else "Step n" is the second. */
              readonly names: readonly Labels[];
              /** The other recipe of the one waiting timer; the rows name each one of several. */
              readonly recipe: string | undefined;
              /** "2 timers", for two or more waiting: it stands for names that do not fit. */
              readonly waiting: string | undefined;
              readonly ago: string;
              readonly doneWord: string;
              readonly action: Labels;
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
    const names = all.map(({ name }) => name).join(', ');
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

    return {
        kind: ringing === undefined ? 'done' : 'ringing',
        names: all.map((timer) => (timer.recipe === undefined ? labelsOf(timer, input) : [timer.name])),
        ago: since ?? copy.bar.justNow,
        doneWord: copy.bar.done,
        action: ringing === undefined ? [copy.bar.tapToOpen[press]] : [copy.bar.tapToSilence[press], copy.bar.silence],
        count,
        recipe: several ? undefined : who.recipe,
        waiting: several ? pluralOf(copy.bar.count, waiting.length, input.locale) : undefined,
        spoken: sentences([copy.bar.timers, ...said, count?.words, last]),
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
        name: who.recipe === undefined ? labelsOf(who, input) : [`${who.name}, ${who.recipe}`, who.name],
        fraction: timeLeftFraction(lead, nowMs),
        pausedWord: lead.kind === 'paused' ? copy.bar.paused : undefined,
        count: countOf(input),
        spoken: sentences([
            copy.bar.timers,
            fillTemplate(template, {
                name: who.name,
                remaining: spokenTimeLeft(left, cooking.duration, locale),
            }),
            who.recipe,
            running < 2 ? undefined : fillTemplate(copy.bar.running, { count: running }),
            copy.bar.open,
        ]),
    };
}

/** Parts said one after another, each as its own sentence. */
function sentences(parts: readonly (string | undefined)[]): string {
    return `${parts.filter((part) => part !== undefined).join('. ')}.`;
}

/** The running timer that rings next, else the timer paused last. */
function leadOf(live: readonly ActiveTimer[]): RunningTimer | PausedTimer | undefined {
    const running = live.filter((timer): timer is RunningTimer => timer.kind === 'running');
    const paused = live.filter((timer): timer is PausedTimer => timer.kind === 'paused');

    return running.sort((a, b) => a.endsAt - b.endsAt).at(0) ?? paused.sort((a, b) => b.pausedAt - a.pausedAt).at(0);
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

    const [first, ...rest] = timerOrder(state).flatMap((entry) =>
        entry.kind === 'live' && isWaitingForCook(entry.timer) ? [entry.timer] : [],
    );

    if (first !== undefined) {
        return { kind: 'closed', bar: doneBar([first, ...rest], input) };
    }

    const lead = leadOf(state.timers);

    return lead === undefined ? { kind: 'none' } : { kind: 'closed', bar: countingBar(lead, input) };
}
