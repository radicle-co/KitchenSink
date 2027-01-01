/**
 * `make*` factories for the facts the public-version machine reads. Every server answer is parsed with its published
 * schema as it is built, so a test cannot state a body the service could not send.
 */
import { importViewSchema, publicVersionJobResponseSchema } from '@kitchensink/schema-recipe';
import type { ImportView, PublicVersionJobResponse, PublicVersionOffer } from '@kitchensink/schema-recipe';
import type { ImportItemRead } from '@kitchensink/recipe-service-client';

import { INITIAL_IMPORT_CHOICE } from '../importChoiceMachine.js';
import type { ImportChoiceFacts, ImportChoiceLocal, Read, ReadyJob } from '../importChoiceMachine.js';

export const IMPORT_ID = '00000000-0000-4000-8000-00000000f001';
export const JOB_ID = '00000000-0000-4000-8000-00000000f002';
export const RECIPE_ID = '00000000-0000-4000-8000-00000000f003';
export const PUBLIC_RECIPE_ID = '00000000-0000-4000-8000-00000000f004';

export const OFFERS = {
    choice: { kind: 'choice', credit: 'free' },
    privateOnly: { kind: 'privateOnly', reason: 'aiOptOut' },
    publicExists: { kind: 'publicExists', status: 'published', recipeId: PUBLIC_RECIPE_ID },
    publicOnly: { kind: 'publicOnly', credit: 'paid' },
    deadEnd: { kind: 'deadEnd', reason: 'noWrite' },
} as const satisfies Record<PublicVersionOffer['kind'], PublicVersionOffer>;

interface ItemOptions {
    readonly offer?: PublicVersionOffer;
    readonly stage?: 'matched' | 'saved';
    readonly recipeId?: string | null;
    readonly channel?: 'paste' | 'bulk';
    readonly jobState?: PublicVersionJobResponse['state'];
    readonly expectedTotal?: number;
}

/** The import page that holds one pasted item, not yet saved. */
export function makeImportBody(options: ItemOptions = {}): ImportView {
    const { stage = 'matched', recipeId = null, jobState, expectedTotal = 1 } = options;
    const channel = 'channel' in options ? options.channel : 'paste';

    return importViewSchema.parse({
        id: IMPORT_ID,
        matchMode: 'keepAsWritten',
        visibility: 'private',
        cursorOrdinal: 0,
        reviewClosed: false,
        version: 'v1',
        expectedTotal,
        allowance: { limit: 15, used: 1, resetsAt: null },
        pause: null,
        counts: { total: expectedTotal, received: 0, parsing: 0, matched: expectedTotal, saved: 0, refused: 0 },
        items: [
            {
                ordinal: 0,
                title: 'Soup',
                stage,
                review: 'pending',
                statement: null,
                visibility: null,
                recipeId,
                issue: null,
                offer: 'offer' in options ? options.offer : OFFERS.choice,
                channel,
                publicVersionJob: jobState === undefined ? null : { jobId: JOB_ID, state: jobState },
            },
        ],
        nextAfter: null,
    });
}

/** The one item of {@link makeImportBody}, as the client reads it. */
export function makeItemRead(options: ItemOptions = {}): ImportItemRead {
    const view = makeImportBody(options);

    const item = view.items.at(0);

    if (item === undefined) {
        throw new Error('The page holds no item.');
    }

    return { item, allowance: view.allowance };
}

const READY = {
    output: {
        title: 'Soup',
        steps: [{ text: 'Boil it.' }],
        ingredients: [],
        servings: 2,
        prepTimeMinutes: null,
        cookTimeMinutes: 10,
        totalTimeMinutes: 10,
    },
    leftOut: [],
    shownVersion: 'v1',
};

/** A job in `state`, after `attempts` writings. */
export function makeJob(
    state: PublicVersionJobResponse['state'],
    attempts = 1,
    refusal?: 'factMissing' | 'factAdded' | 'tooSimilar' | 'unreadable',
): PublicVersionJobResponse {
    return publicVersionJobResponseSchema.parse({ state, attempts, refusal, ...(state === 'ready' && READY) });
}

/** A ready job, narrowed by its state. */
export function makeReadyJob(attempts = 1): ReadyJob {
    const job = makeJob('ready', attempts);

    if (job.state !== 'ready') {
        throw new Error('The job is not ready.');
    }

    return job;
}

/** A read with no answer: still on its way unless `extra` says otherwise. */
export function makeUnread(extra: Partial<Omit<Read<never>, 'data'>> = {}): Read<never> {
    return { data: undefined, gone: false, failed: false, fetching: false, lastFailed: false, ...extra };
}

/** A read that has its answer. */
export function makeRead<TData>(data: TData, extra: Partial<Omit<Read<TData>, 'data'>> = {}): Read<TData> {
    return { data, gone: false, failed: false, fetching: false, lastFailed: false, ...extra };
}

/** An item entry whose item is read and offers a choice. */
export function makeItemFacts(
    item: ImportItemRead = makeItemRead(),
    extra: Partial<ImportChoiceFacts> = {},
): ImportChoiceFacts {
    return {
        entry: { kind: 'item', importId: IMPORT_ID, ordinal: 0 },
        item: makeRead(item),
        job: makeUnread(),
        shareOffer: makeUnread(),
        versionOffer: makeUnread(),
        ...extra,
    };
}

/** A saved recipe's entry, with `jobId` as its latest job. */
export function makeRecipeFacts(jobId: string | undefined, extra: Partial<ImportChoiceFacts> = {}): ImportChoiceFacts {
    return {
        ...makeItemFacts(),
        entry: { kind: 'recipe', recipeId: RECIPE_ID, ...(jobId !== undefined && { jobId }) },
        item: makeUnread(),
        ...extra,
    };
}

export function makeLocal(extra: Partial<ImportChoiceLocal> = {}): ImportChoiceLocal {
    return { ...INITIAL_IMPORT_CHOICE, ...extra };
}
