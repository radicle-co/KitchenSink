/**
 * @module createTimerAlerts — keeps the phone's alerts the same as the timer record, and decides which end the phone
 * told and which the app must ring for (plan 0020, KTD1 to KTD6 and KTD11).
 *
 * It lives once for each process, not in the tree: what it set, when Commise was away and which ends it left to the
 * phone must survive a screen that Android builds again. The tree only connects it. Runs are in a row, never two at
 * once, and each reads the newest state when it starts.
 *
 * @pattern Reconciler — `alertChanges` compares, this applies
 * @pattern Observer — it hears the kept record, the app state, the timers' ends and the phone
 */
import { activeTimerOf, type KeptSessionStore } from '@commise/features-recipes/session';
import type { ActiveTimer, RunningTimer, TimerEvent, TimerLabel } from '@kitchensink/cooking-core';
import type { ErrorReporter } from '@commise/features-core';

import type { CookingMessages } from '../messages.js';
import { alertChanges } from './alertChanges.js';
import type { AlertPermission, AlertPhone, AlertRef, PhoneAlert } from './alertPhone.js';
import { alertWords, type AlertRecipe } from './alertWords.js';
import { awaySpansAfter, endedWhileAway, type AwaySpan } from './awaySpan.js';
import { TimerAlertError, type AlertFailure } from './errors.js';

/** The soonest end that is set. The phone refuses or drops a past one. */
const MIN_AHEAD_MS = 2000;

/** The app's state, as React Native names it. */
export interface AlertAppState {
    current(): string;
    subscribe(listener: (state: string) => void): () => void;
}

/** What the tree lends: the timers of this screen tree, the recipes at hand and the app's language. */
export interface AlertSession {
    onEnded(listener: (event: Pick<TimerEvent, 'id' | 'run'>) => void): () => void;
    /** The typed name, which the record does not hold. */
    labelOf(id: string): TimerLabel | undefined;
    recipeOf(recipeId: string): AlertRecipe | undefined;
    copy(): CookingMessages;
    /** The phone told the cook about this end: the app does not ring for it. */
    alerted(id: string, run: number): void;
    /** The phone did not tell the cook after all: the app rings. */
    alertMissed(id: string, run: number): void;
}

export interface TimerAlertsDeps {
    readonly phone: AlertPhone;
    readonly kept: Pick<KeptSessionStore, 'getSnapshot' | 'subscribe'>;
    readonly appState: AlertAppState;
    readonly now: () => number;
    readonly report: ErrorReporter;
}

export interface TimerAlerts {
    /** Connects the tree. Returns the way to let go. */
    connect(session: AlertSession): () => void;
    /** Whether an alert can show, as last read. `undefined` before the first answer. */
    readonly getSnapshot: () => AlertPermission | undefined;
    readonly subscribe: (listener: () => void) => () => void;
    /** The Profile row's press: the phone's question when it was never asked, else its settings. */
    press(): Promise<void>;
    /** The cook tapped an alert, which proves that it arrived. */
    tapped(id: string, run: number): void;
}

type Answer<T> = { readonly ok: true; readonly value: T } | { readonly ok: false };

/**
 * An end that was left to the phone. `open` until it is known whether the alert arrived; `unheard` when it did not and
 * no tree was connected to say so.
 */
interface Mark {
    readonly run: number;
    state: 'open' | 'arrived' | 'unheard' | 'final';
}

const runKey = ({ id, run }: AlertRef): string => `${id}:${String(run)}`;

/**
 * The timer alerts of one process.
 *
 * @param deps - The phone, the kept record, the app state, the clock and the error report.
 * @returns The reconciler.
 * @sideEffect Listens to the record, the app state and the phone for as long as the process lives.
 */
export function createTimerAlerts({ phone, kept, appState, now, report }: TimerAlertsDeps): TimerAlerts {
    let spans: readonly AwaySpan[] = awaySpansAfter([], appState.current(), now());
    let session: AlertSession | undefined;
    let permission: AlertPermission | undefined;
    let wipe = false;
    let running = false;
    let again = false;
    const setHere = new Map<string, PhoneAlert>();
    const marks = new Map<string, Mark>();
    /** Each (id, run) whose alert came while in front, so nobody saw it. */
    const received = new Set<string>();
    const reported = new Set<string>();
    const listeners = new Set<() => void>();

    /** One report for each code and timer run: a phone that keeps failing is one fault, not many. */
    function reportOnce(code: AlertFailure, about: string): void {
        if (!reported.has(`${code}:${about}`)) {
            reported.add(`${code}:${about}`);
            report(new TimerAlertError(code));
        }
    }

    async function attempt<T>(code: AlertFailure, about: string, work: () => Promise<T>): Promise<Answer<T>> {
        try {
            return { ok: true, value: await work() };
        } catch {
            reportOnce(code, about);

            return { ok: false };
        }
    }

    function timers(): readonly ActiveTimer[] | undefined {
        const snapshot = kept.getSnapshot();

        return snapshot.status === 'ready' ? snapshot.doc.timers.map(activeTimerOf) : undefined;
    }

    async function cancel(id: string): Promise<void> {
        if ((await attempt('cancel', id, () => phone.cancel(id))).ok) {
            setHere.delete(id);
        }
    }

    function missed(id: string, mark: Mark): void {
        if (session === undefined) {
            mark.state = 'unheard';

            return;
        }

        mark.state = 'final';
        session.alertMissed(id, mark.run);
    }

    /** Looks once at each open mark: did its alert reach the cook? */
    async function checkMarks(listed: Answer<readonly PhoneAlert[]>): Promise<void> {
        for (const [id, mark] of marks) {
            if (mark.state === 'unheard') {
                missed(id, mark);
            }

            if (mark.state !== 'open') {
                continue;
            }

            const ref = { id, run: mark.run };
            const pending = listed.ok && listed.value.some((alert) => runKey(alert) === runKey(ref));

            if (permission === 'on' && listed.ok && !pending && !received.has(runKey(ref))) {
                mark.state = 'arrived';
                continue;
            }

            await cancel(id);
            missed(id, mark);
        }
    }

    /** Drops what is remembered of a timer that is gone or has another run, before any call about it. */
    function forget(current: readonly ActiveTimer[]): void {
        const live = new Set(current.map(runKey));

        for (const [id, mark] of marks) {
            if (!live.has(runKey({ id, run: mark.run }))) {
                marks.delete(id);
            }
        }

        for (const key of received) {
            if (!live.has(key)) {
                received.delete(key);
            }
        }
    }

    /** Sets one alert. `false` when it is not set, for whatever reason. */
    async function setAlert(timer: RunningTimer, same: PhoneAlert | undefined): Promise<boolean> {
        if (session === undefined || permission !== 'on' || timer.endsAt - now() < MIN_AHEAD_MS) {
            return false;
        }

        const alert: PhoneAlert = same ?? {
            id: timer.id,
            run: timer.run,
            endsAt: timer.endsAt,
            ...alertWords(
                { ...timer, label: session.labelOf(timer.id) },
                session.recipeOf(timer.recipeId),
                session.copy(),
            ),
        };
        const { ok } = await attempt('set', runKey(timer), () => phone.set(alert));

        if (ok) {
            setHere.set(timer.id, alert);
        } else {
            setHere.delete(timer.id);
        }

        return ok;
    }

    async function apply(
        current: readonly ActiveTimer[],
        listed: readonly PhoneAlert[],
        inFront: boolean,
    ): Promise<void> {
        const changes = alertChanges(current, listed, setHere, inFront);

        for (const id of changes.cancel) {
            await cancel(id);
        }

        for (const { timer, listed: same } of changes.set) {
            // A listed alert with another run or end would sound at the old time.
            const stale = same === undefined && listed.some(({ id }) => id === timer.id);

            if (!(await setAlert(timer, same)) && stale) {
                await cancel(timer.id);
            }
        }
    }

    async function run(): Promise<void> {
        const answer = await attempt('permission', '', () => phone.permission());
        const next = answer.ok ? answer.value : undefined;

        if (next !== permission) {
            permission = next;
            listeners.forEach((listener) => {
                listener();
            });
        }

        if (wipe) {
            wipe = false;
            setHere.clear();
            marks.clear();
            received.clear();
            wipe = !(await attempt('removeAll', '', () => phone.removeAll())).ok || wipe;
        }

        if (session === undefined || timers() === undefined) {
            return;
        }

        // Read before the list: a list taken while away says nothing about arrival.
        const inFront = appState.current() !== 'background';
        const listed = await attempt('list', '', () => phone.list());
        const current = timers();

        if (current === undefined) {
            return;
        }

        forget(current);

        if (inFront) {
            await checkMarks(listed);
        }

        // Without the list, what this process set is the best knowledge of what is pending.
        await apply(current, listed.ok ? listed.value : [...setHere.values()], inFront);

        if (inFront) {
            await attempt('dismissAll', '', () => phone.dismissAll());
        }
    }

    function request(): void {
        again = true;

        if (running) {
            return;
        }

        running = true;

        void (async () => {
            while (again) {
                again = false;

                try {
                    await run();
                } catch {
                    // Our own error, which can hold the cook's words. A loop that ended here would never start again.
                    reportOnce('run', '');
                }
            }

            running = false;
        })();
    }

    function heardRecord(): void {
        // Latched: a run takes only the newest state, and cook B can be ready before the run for the sign-out.
        wipe ||= kept.getSnapshot().status === 'signedOut';
        request();
    }

    appState.subscribe((state) => {
        spans = awaySpansAfter(spans, state, now());

        if (state === 'active') {
            request();
        }
    });
    kept.subscribe(heardRecord);
    phone.onReceived((alert) => {
        received.add(runKey(alert));

        const mark = marks.get(alert.id);

        if (mark?.run === alert.run && mark.state === 'arrived') {
            missed(alert.id, mark);
        }
    });

    /** Must decide in this turn: the timer store writes `ring` right after its listeners, and then the app sounds. */
    function ended({ id, run: endedRun }: Pick<TimerEvent, 'id' | 'run'>): void {
        // The timer store can hear the return before this module does, so the open span is closed here.
        spans = awaySpansAfter(spans, appState.current() === 'background' ? 'background' : 'active', now());

        const timer = timers()?.find((each) => each.id === id && each.run === endedRun);
        const set = setHere.get(id);

        if (timer === undefined || timer.kind === 'paused' || set === undefined) {
            return;
        }

        const end = timer.kind === 'running' ? timer.endsAt : timer.endedAt;

        if (set.run !== endedRun || set.endsAt !== end || !endedWhileAway(spans, end)) {
            return;
        }

        if (marks.get(id)?.run !== endedRun) {
            marks.set(id, { run: endedRun, state: 'open' });
            session?.alerted(id, endedRun);
        }

        request();
    }

    return {
        connect(next) {
            session = next;

            const stop = next.onEnded(ended);

            heardRecord();

            return () => {
                stop();

                if (session === next) {
                    session = undefined;
                }
            };
        },
        getSnapshot: () => permission,
        subscribe(listener) {
            listeners.add(listener);

            return () => listeners.delete(listener);
        },
        async press() {
            // A press before the first answer must not open the settings of a phone that was never asked.
            const read = await attempt('permission', '', () => phone.permission());

            if (read.ok && read.value === 'neverAsked') {
                await attempt('ask', '', () => phone.ask());
            } else {
                await attempt('openSettings', '', () => phone.openSettings());
            }

            request();
        },
        tapped(id, tappedRun) {
            // A tap on an older alert says nothing about a newer run.
            if ((marks.get(id)?.run ?? 0) <= tappedRun) {
                marks.set(id, { run: tappedRun, state: 'final' });
            }

            session?.alerted(id, tappedRun);
        },
    };
}
