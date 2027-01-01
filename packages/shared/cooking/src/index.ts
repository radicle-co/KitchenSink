/**
 * `@kitchensink/cooking-core` — platform-free domain logic for Cooking Mode (feature 008).
 *
 * Contains no UI and no platform SDK. Recipe-shaped types come from `@kitchensink/recipe-core`
 * (GR-007).
 */

// ── Cookability: which steps count, and whether a recipe can be cooked ─────────
export { countCookableSteps, isCookable } from './cookability.js';
export type { CookabilityInput } from './cookability.js';

// ── Errors ───────────────────────────────────────────────────────────────────
export {
    InvalidLineIndexError,
    InvalidStepIndexError,
    InvalidTimerDurationError,
    InvalidTotalStepsError,
    isInvalidLineIndexError,
    isInvalidStepIndexError,
    isInvalidTimerDurationError,
    isInvalidTotalStepsError,
} from './errors.js';

// ── Steps as the cook walks them: lines and place (FR-032, FR-033, FR-033a) ──
export { STEP_LINE_ABBREVIATIONS, splitStepLines } from './stepLines.js';
export { INGREDIENT_LINE_DIGEST_VERSION, ingredientLineDigest } from './ingredientLineDigest.js';
export type { IngredientLineDigestInput } from './ingredientLineDigest.js';
export { STEP_DIGEST_VERSION, matchStep, matchStepStrict, normalizeStepText, stepDigest } from './stepDigest.js';
export type { StepRef } from './stepDigest.js';
export { cookingStepsOf } from './cookingSteps.js';
export { stepDigestsOf } from './stepDigestsOf.js';
export type { CookingStep } from './cookingSteps.js';
export { linePlace, stepPlace } from './place.js';
export type { LinePlace, StepPlace } from './place.js';
export { cookLinkOutcome } from './cookLinkOutcome.js';
export type { CookLinkInput, CookLinkOutcome } from './cookLinkOutcome.js';

// ── The session: step navigation and line ticks (FR-032, FR-033) ─────────────
export { advance, createSession, goBack, sessionStatus } from './session.js';
export type { CreateSessionInput, SessionStatus } from './session.js';
export type { CookingSession } from './types.js';
export {
    allLinesTicked,
    createLineTicks,
    focusLineIndex,
    focusLineOf,
    isLineTicked,
    tickedLineCount,
    tickLine,
    untickLine,
} from './lineTicks.js';
export type { FocusLineInput, LineKey, LineTicks, TappedLine } from './lineTicks.js';

// ── The timer: one reducer over a list, and the reader of a step's duration ──
export {
    MAX_TIMER_MS,
    MIN_TIMER_MS,
    NO_TIMER,
    TIMER_LIMIT,
    alarmQueue,
    isValidTimerMs,
    isWaitingForCook,
    reduceTimer,
    timeLeftMs,
    timeLeftFraction,
    timerOrder,
} from './timer.js';
export type {
    ActiveTimer,
    EndedAwayTimer,
    HeldTimer,
    PausedTimer,
    RingingTimer,
    RunningTimer,
    TimerBase,
    TimerCommand,
    TimerEvent,
    TimerLabel,
    TimerOrigin,
    TimerMove,
    TimerOrderEntry,
    TimerRefusal,
    TimerResult,
    TimerState,
} from './timer.js';
export { durationParts, elapsedParts, offerSecondsOf, readDuration, stepWaitsOf } from './duration.js';
export type { HmsParts, ElapsedParts, OfferInput, StepWaits, StepWaitsInput, Wait } from './duration.js';
export { jobShapeOf } from './jobShape.js';
export type { JobRow, JobShape, JobShapeInput, JobStepInput, JobTotal } from './jobShape.js';
export type { DurationReading, ReadingSpan } from './durationReading.js';
export { lineLabelOf } from './lineLabel.js';

// ── The alarm's quote: the line a step's timer came from, and the line shown when it ends in a doneness cue ──
export { sourceLineOf } from './sourceLine.js';
export type { SourceLine, SourceLineInput } from './sourceLine.js';
export { stepCueLine } from './stepCue.js';
export type { StepCueInput } from './stepCue.js';
export type { CatalogLanguage } from './cueRules.js';
