/**
 * One attempt of one recipe: the stored answer, or a call that is reserved, sent, stored and settled. A stored
 * answer that is a bare client error says nothing about the model, and is asked again.
 *
 * @pattern Reserve-then-settle
 */
import { setTimeout } from 'node:timers/promises';

import {
    actualCostMicros,
    inputTokenBound,
    inputTokensBeyondBound,
    worstCaseMicros,
} from '@kitchensink/recipe-core/spend/spend-arithmetic';

import type { ConverseOutcome, ConverseRequest } from '../../src/BedrockConverseClient.js';
import {
    BedrockClientError,
    isBedrockAccessDeniedError,
    isBedrockClientError,
    isBedrockInvalidRequestError,
    isBedrockThrottledError,
    isBedrockUnavailableError,
} from '../../src/errors.js';
import type { Attempt, AttemptKey } from './answerStore.js';
import { settingsDigest, type CallSettings } from './callSettings.js';
import type { Candidate } from './candidates.js';
import { sha256Hex } from './digest.js';
import { BakeOffRefusal } from './refusal.js';
import { staysUnder } from './spendLedger.js';
import type { Run } from './startRun.js';

/** Calls that were no attempt, in a row for one recipe, before the run ends. */
const MOST_REFUSALS = 5;
const FIRST_WAIT_MS = 1_000;

/** What one attempt asks. */
export interface PaidRequest {
    readonly candidate: Candidate;
    readonly systemPrompt: string;
    readonly userMessage: string;
    readonly templateDigest: string;
    readonly recipeId: string;
    readonly attempt: number;
    readonly settings: CallSettings;
    readonly digests: Attempt['digests'];
}

/** What came of it. */
type CallResult =
    | {
          readonly kind: 'attempt';
          readonly attempt: Attempt;
          /** This call paid for it; a replay did not. */
          readonly fresh: boolean;
          /** The call just made ended in an error, with no answer of the model. */
          readonly failed: boolean;
      }
    | { readonly kind: 'stopModel'; readonly why: string }
    | {
          readonly kind: 'stopRun';
          readonly why: 'money' | 'fiveRefusals' | 'inputBeyondBound';
          readonly attempt?: Attempt;
      };

/** Time and waiting, so that a test needs neither. */
interface Clock {
    now(): number;
    sleep(milliseconds: number): Promise<void>;
}

const SYSTEM_CLOCK: Clock = {
    // Monotonic: the wall clock can step back, and a negative time would be a line that does not read.
    now: () => Math.round(performance.now()),
    sleep: (milliseconds) => setTimeout(milliseconds),
};

/** The name that {@link BedrockClientError} itself has: an error the client could not place. */
const BARE_ERROR = new BedrockClientError('').name;

type PaidRun = Pick<Run, 'client' | 'ledger' | 'store' | 'limitMicros' | 'loggingChecked' | 'modelIds'>;

const boundOf = ({ systemPrompt, userMessage }: PaidRequest): number => inputTokenBound([systemPrompt, userMessage]);

/** @returns The most this call can cost, in micro-dollars. Pure. */
export function worstCaseOf(request: PaidRequest): number {
    return worstCaseMicros(request.candidate.rate, boundOf(request), request.settings.maxOutputTokens);
}

/** A call that was no attempt. */
type Refusal = 'refused' | 'throttled' | 'outage';

/**
 * What a failed call costs, by the CLASS of its error. ⛔ Never by `settlement`: it refunds calls that a model
 * may have worked on. A class that is new falls into `attempt`, charged in full.
 */
function fateOf(error: unknown): Refusal | 'attempt' {
    if (isBedrockThrottledError(error)) {
        return 'throttled';
    }

    if (isBedrockAccessDeniedError(error) || isBedrockInvalidRequestError(error)) {
        return 'refused';
    }

    return isBedrockUnavailableError(error) ? 'outage' : 'attempt';
}

const nameOf = (error: unknown): string => (error instanceof Error ? error.name : 'non-Error');

function answerOf(outcome: ConverseOutcome): Attempt['answer'] {
    if (outcome.stopReason !== undefined && outcome.stopReason !== 'end_turn') {
        return { kind: 'none', why: `stopped: ${outcome.stopReason}` };
    }

    return outcome.kind === 'answered' ? { kind: 'text', text: outcome.text } : { kind: 'none', why: outcome.reason };
}

type Reply =
    | { readonly kind: 'arrived'; readonly outcome: ConverseOutcome; readonly milliseconds: number }
    | { readonly kind: 'failed'; readonly error: unknown; readonly milliseconds: number };

/** @sideEffect Calls Bedrock. */
async function send(run: PaidRun, request: PaidRequest, clock: Clock): Promise<Reply> {
    const { systemPrompt, userMessage, settings, candidate } = request;
    const asked: ConverseRequest = {
        invocationId: candidate.invocationId,
        systemPrompt,
        userMessage,
        maxOutputTokens: settings.maxOutputTokens,
        temperature: settings.temperature,
        serviceTier: settings.serviceTier,
    };
    const start = clock.now();

    try {
        const outcome = await run.client.converse(asked);

        return { kind: 'arrived', outcome, milliseconds: clock.now() - start };
    } catch (error) {
        return { kind: 'failed', error, milliseconds: clock.now() - start };
    }
}

const usageOf = (reply: Reply) => (reply.kind === 'arrived' ? reply.outcome.usage : undefined);

/**
 * The real cost, or the worst case when the count cannot be true: none at all, no input, or a text that took no
 * output.
 */
function costOfReply(request: PaidRequest, usage: ReturnType<typeof usageOf>, answer: Attempt['answer']): number {
    const input = (usage?.inputTokens ?? 0) + (usage?.cacheReadInputTokens ?? 0) + (usage?.cacheWriteInputTokens ?? 0);

    if (usage === undefined || input === 0 || (answer.kind === 'text' && usage.outputTokens === 0)) {
        return worstCaseOf(request);
    }

    return actualCostMicros(request.candidate.rate, usage);
}

/** What is kept of a call that ended in an error. Of one the client could not place, its own message too. Pure. */
function failureOf(error: unknown): Attempt['answer'] {
    const why = nameOf(error);

    return isBedrockClientError(error) && why === BARE_ERROR
        ? { kind: 'none', why, unplaced: error.message }
        : { kind: 'none', why };
}

/** What an attempt that reached the model cost, and how it is kept. */
function record(run: PaidRun, request: PaidRequest, key: AttemptKey, reply: Reply, waited: number): Attempt {
    const usage = usageOf(reply);
    const answer = reply.kind === 'arrived' ? answerOf(reply.outcome) : failureOf(reply.error);

    return {
        ...key,
        templateDigest: request.templateDigest,
        answer,
        inputTokens: usage?.inputTokens ?? null,
        outputTokens: usage?.outputTokens ?? null,
        micros: costOfReply(request, usage, answer),
        milliseconds: reply.milliseconds,
        waitedMilliseconds: waited,
        loggingChecked: run.loggingChecked,
        digests: request.digests,
    };
}

/**
 * The answer is on the disk before the money is settled.
 *
 * @sideEffect Writes the ledger and the store.
 */
function keep(run: PaidRun, request: PaidRequest, reservation: string, attempt: Attempt, reply: Reply): CallResult {
    run.store.add(attempt);
    run.ledger.settle(reservation, attempt.micros);

    const usage = usageOf(reply);

    if (usage !== undefined && inputTokensBeyondBound(boundOf(request), usage) > 0) {
        return { kind: 'stopRun', why: 'inputBeyondBound', attempt };
    }

    return { kind: 'attempt', attempt, fresh: true, failed: reply.kind === 'failed' };
}

/** @returns What a stored answer to this request is known by. Pure. */
export function attemptKeyOf(request: PaidRequest): AttemptKey {
    return {
        model: request.candidate.invocationId,
        promptDigest: sha256Hex(JSON.stringify([request.systemPrompt, request.userMessage])),
        settingsDigest: settingsDigest(request.settings),
        recipeId: request.recipeId,
        attempt: request.attempt,
    };
}

/** @returns The stored answer that stands for this request, if it is not one to ask again. Pure. */
export function storedAttempt(store: Run['store'], request: PaidRequest): Attempt | undefined {
    const stored = store.find(attemptKeyOf(request));

    return stored?.answer.kind === 'none' && stored.answer.why === BARE_ERROR ? undefined : stored;
}

/** Whether the call ended in an error and left no answer of the model: a timeout, or one the client cannot place. Pure. */
export const endedInError = ({ answer }: Attempt): boolean => answer.kind === 'none' && answer.why.endsWith('Error');

/** Whether a stored answer to this request is there and is asked again. Pure. */
export const isAskedAgain = (store: Run['store'], request: PaidRequest): boolean =>
    store.find(attemptKeyOf(request)) !== undefined && storedAttempt(store, request) === undefined;

/** A replay. An input over its bound stays a stop: the bound is wrong, and only a changed one may go on. */
function replay(request: PaidRequest, attempt: Attempt): CallResult {
    return (attempt.inputTokens ?? 0) > boundOf(request)
        ? { kind: 'stopRun', why: 'inputBeyondBound', attempt }
        : { kind: 'attempt', attempt, fresh: false, failed: false };
}

/**
 * An outage is charged in full; a call that was refused or throttled cost nothing.
 *
 * @sideEffect Writes the ledger.
 */
function closeRefused(run: PaidRun, reservation: string, fate: Refusal, worst: number): void {
    if (fate === 'outage') {
        run.ledger.settle(reservation, worst);
    } else {
        run.ledger.release(reservation);
    }
}

/**
 * Wait longer after each refusal, and not at all after the last.
 *
 * @returns The milliseconds that the account's own limit caused.
 * @sideEffect Sleeps.
 */
async function waitAfter(refusals: number, fate: Refusal, clock: Clock): Promise<number> {
    if (refusals >= MOST_REFUSALS) {
        return 0;
    }

    const wait = FIRST_WAIT_MS * 2 ** (refusals - 1);

    await clock.sleep(wait);

    return fate === 'throttled' ? wait : 0;
}

/**
 * @returns The attempt, from the store when it is there; else what stops the model or the run.
 * @sideEffect Calls Bedrock, waits, and writes the ledger and the store.
 */
export async function paidCall(run: PaidRun, request: PaidRequest, clock: Clock = SYSTEM_CLOCK): Promise<CallResult> {
    if (!run.modelIds.includes(request.candidate.invocationId)) {
        throw new BakeOffRefusal(`${request.candidate.invocationId} is not a model this run was started with`);
    }

    const key = attemptKeyOf(request);
    const stored = storedAttempt(run.store, request);

    if (stored !== undefined) {
        return replay(request, stored);
    }

    const worst = worstCaseOf(request);
    let waited = 0;

    for (let refusals = 1; refusals <= MOST_REFUSALS; refusals += 1) {
        if (!staysUnder(run.ledger.spentMicros(worst), worst, run.limitMicros)) {
            return { kind: 'stopRun', why: 'money' };
        }

        const reservation = run.ledger.reserve(worst);
        const reply = await send(run, request, clock);
        const fate = reply.kind === 'arrived' ? 'attempt' : fateOf(reply.error);

        if (reply.kind === 'arrived' || fate === 'attempt') {
            return keep(run, request, reservation, record(run, request, key, reply, waited), reply);
        }

        closeRefused(run, reservation, fate, worst);

        if (fate === 'refused') {
            return { kind: 'stopModel', why: nameOf(reply.error) };
        }

        waited += await waitAfter(refusals, fate, clock);
    }

    return { kind: 'stopRun', why: 'fiveRefusals' };
}
