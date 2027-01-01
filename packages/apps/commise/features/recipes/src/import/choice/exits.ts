/**
 * Every page's buttons and the ONE command behind each (FR-044, design spec section 5). All pages take their buttons
 * from here. Back never calls a route, on any path.
 *
 * @pattern Specification - one pure table from page, path and private places to the command, landing and announcement
 */
import { PUBLIC_VERSION_ATTEMPT_LIMIT } from './importChoiceMachine.js';
import type { ExitButton, ImportChoicePath, ImportChoiceScreen } from './importChoiceMachine.js';

export interface Exit {
    /** `save` is the host's ordinary save of the item. */
    readonly command: 'none' | 'keepPrivate' | 'cancel' | 'deleteImport' | 'retry' | 'save';
    readonly landing: 'stay' | 'choice' | 'previous' | 'recipe' | 'myRecipes';
    /** Made once the server has done what it says. */
    readonly announce: 'leaveSaved' | 'discardDone' | 'deadEndClosed' | null;
}

export interface ExitContext {
    readonly path: ImportChoicePath;
    /** A private place is free now. */
    readonly freeSlot: boolean;
    /** The item still offers the public version, so Back can show the choice again. */
    readonly hasChoice: boolean;
}

export type Exits = Partial<Record<ExitButton, Exit>>;

const exit = (command: Exit['command'], landing: Exit['landing'], announce: Exit['announce'] = null): Exit => ({
    command,
    landing,
    announce,
});

const RETRY = exit('retry', 'stay');

/** The buttons whose press drops the edits of the reading page. Pure. */
export function asksFirst(button: ExitButton): boolean {
    return button === 'back' || button === 'retry' || button === 'keepPrivate';
}

/** Whether the page stands on a job that is not cancelled. Pure. */
function hasJob(screen: ImportChoiceScreen): boolean {
    switch (screen.kind) {
        case 'writing':
        case 'review':
        case 'budget':
        case 'unknown':
            return true;
        case 'blocked':
        case 'failed':
            return screen.version !== null;
        case 'oneWay':
            return screen.jobId !== null;
        default:
            return false;
    }
}

/** "Keep it just for me" with a free private place, else "Discard this import". Pure. */
function keepOrDiscard(screen: ImportChoiceScreen, freeSlot: boolean): Exits {
    const live = hasJob(screen);

    if (freeSlot) {
        return { keepPrivate: live ? exit('keepPrivate', 'recipe') : exit('save', 'stay') };
    }

    return { discard: exit(live ? 'cancel' : 'deleteImport', 'myRecipes', 'discardDone') };
}

const retryUnlessFinal = (final: boolean): Exits => (final ? {} : { retry: RETRY });

/** The buttons of "For everyone", Back apart. Pure. */
function publicExits(screen: ImportChoiceScreen, freeSlot: boolean): Exits {
    switch (screen.kind) {
        case 'writing':
            return { discard: exit('cancel', 'myRecipes', 'discardDone') };
        case 'review':
            return {
                ...keepOrDiscard(screen, freeSlot),
                ...retryUnlessFinal(screen.version.attempts >= PUBLIC_VERSION_ATTEMPT_LIMIT),
            };
        case 'blocked':
        case 'failed':
            return { ...keepOrDiscard(screen, freeSlot), ...retryUnlessFinal(screen.final) };
        case 'budget':
            return keepOrDiscard(screen, freeSlot);
        case 'choice':
            return freeSlot ? { saveCopy: exit('save', 'stay') } : {};
        case 'oneWay':
            if (screen.offer.kind === 'publicOnly') {
                return {};
            }

            if (freeSlot) {
                return { saveCopy: exit('save', 'stay') };
            }

            return { discard: exit(screen.jobId === null ? 'deleteImport' : 'cancel', 'myRecipes', 'discardDone') };
        case 'deadEnd':
            return { close: exit('deleteImport', 'myRecipes', 'deadEndClosed') };
        default:
            return {};
    }
}

/** The buttons of a saved copy, Back apart: only these cancel. Pure. */
function savedExits(screen: ImportChoiceScreen): Exits {
    const stop = exit('cancel', 'recipe');

    switch (screen.kind) {
        case 'writing':
        case 'budget':
            return { stop };
        case 'review':
            return { stop, ...retryUnlessFinal(screen.version.attempts >= PUBLIC_VERSION_ATTEMPT_LIMIT) };
        case 'blocked':
        case 'failed':
            return { stop, ...retryUnlessFinal(screen.final) };
        case 'oneWay':
            return { done: screen.jobId === null ? exit('none', 'recipe') : stop };
        default:
            return {};
    }
}

/** Where Back goes. It never sends anything, so it works offline too. Pure. */
function backOf(screen: ImportChoiceScreen, context: ExitContext): Exit {
    if (context.path !== 'public') {
        return exit('none', 'recipe');
    }

    switch (screen.kind) {
        case 'writing':
            return exit('none', 'previous', 'leaveSaved');
        case 'review':
        case 'blocked':
        case 'failed':
        case 'budget':
        case 'unreadLines':
            return exit('none', context.hasChoice ? 'choice' : 'previous');
        default:
            return exit('none', 'previous');
    }
}

/** The buttons of a page. A page with none has finished: `done`, `gone`, `saved` and `idle`. Pure. */
export function exitsOf(screen: ImportChoiceScreen, context: ExitContext): Exits {
    switch (screen.kind) {
        case 'done':
        case 'gone':
        case 'saved':
        case 'idle':
            return {};

        default: {
            const own = context.path === 'public' ? publicExits(screen, context.freeSlot) : savedExits(screen);

            return { ...own, back: backOf(screen, context) };
        }
    }
}
