/** What each refusal of a command does. Every refusal is parsed with its published schema. */
import { describe, expect, it } from 'vitest';

import {
    ImportQuotaExceededError,
    InvalidRequestError,
    PrivateFoodsOnPublicRecipeError,
    PrivateSlotsFullError,
    PublicVersionRefusedError,
    ServiceUnreachableError,
} from '@kitchensink/recipe-service-client';
import { publicVersionRefusalSchema } from '@kitchensink/schema-recipe';

import { JOB_ID, OFFERS, RECIPE_ID } from '../__fixtures__/choiceFacts.js';
import { reactionTo } from '../refusals.js';

const version = { jobId: JOB_ID, attempts: 1 };
const context = { command: 'publish', version, ageAsked: false } as const;

const refused = (body: object) =>
    new PublicVersionRefusedError(409, publicVersionRefusalSchema.parse({ message: 'no', ...body }));

describe('reactionTo', () => {
    it.each([
        [{ code: 'LINES_CHANGED' }, { kind: 'linesChanged', of: version }],
        [{ code: 'PRIVATE_COPY_CHANGED' }, { kind: 'copyChanged', of: version }],
        [{ code: 'TOO_SIMILAR' }, { kind: 'tooSimilar', of: version }],
        [{ code: 'CHECK_UNAVAILABLE' }, { kind: 'checkUnavailable', of: version }],
        [
            { code: 'UNSAFE_CHARACTERS', details: { word: 'sa|t', reason: 'mixedScripts', field: { kind: 'title' } } },
            {
                kind: 'unsafe',
                of: version,
                details: { word: 'sa|t', reason: 'mixedScripts', field: { kind: 'title' } },
            },
        ],
        [
            { code: 'FACT_FLAGS', details: { flags: [{ kind: 'step', line: 'x' }] } },
            { kind: 'factFlags', of: version, flags: [{ kind: 'step', line: 'x' }] },
        ],
        [
            { code: 'LINES_UNREAD', details: { lines: [{ place: 2, text: 'a pinch' }] } },
            { kind: 'unreadLines', lines: [{ place: 2, text: 'a pinch' }] },
        ],
        [
            { code: 'PUBLIC_VERSION_EXISTS', details: { recipeId: null } },
            { kind: 'publicExists', recipeId: null },
        ],
        [{ code: 'ITEM_NOT_READY' }, { kind: 'itemNotReady' }],
    ])('%o tells the cook', (body, notice) => {
        const reaction = reactionTo(refused(body), context);

        expect(reaction).toHaveProperty('kind', 'say');
        expect(reaction).toHaveProperty('notice', notice);
    });

    it.each([
        'LINES_CHANGED',
        'ATTEMPTS_USED',
        'NOT_RETRYABLE',
        'NOT_KEEPABLE',
        'ITEM_NOT_PASTE',
        'IMPORT_AUTHORED_HAS_NO_CHOICE',
    ])('%s reads the item and the job again', (code) => {
        expect(reactionTo(refused({ code }), context).reread).toBe(true);
    });

    it.each(['ITEM_NOT_READY', 'TOO_SIMILAR', 'CHECK_UNAVAILABLE'])('%s keeps everything as it is', (code) => {
        expect(reactionTo(refused({ code }), context).reread).toBe(false);
    });

    it.each(['ITEM_NOT_PASTE', 'IMPORT_AUTHORED_HAS_NO_CHOICE', 'NOT_RETRYABLE', 'NOT_KEEPABLE'])(
        '%s says nothing',
        (code) => {
            expect(reactionTo(refused({ code }), context)).toMatchObject({ kind: 'say', notice: null });
        },
    );

    it('says the attempts are used up only after a start', () => {
        const error = refused({ code: 'ATTEMPTS_USED' });

        expect(reactionTo(error, { ...context, command: 'start' })).toHaveProperty('notice', { kind: 'attemptsUsed' });
        expect(reactionTo(error, { ...context, command: 'retry' })).toMatchObject({ kind: 'say', notice: null });
    });

    it('opens the recipe of a saved item', () => {
        const error = refused({ code: 'ITEM_SAVED', details: { recipeId: RECIPE_ID } });

        expect(reactionTo(error, context)).toEqual({ kind: 'openRecipe', recipeId: RECIPE_ID, reread: false });
    });

    it.each([
        [OFFERS.privateOnly, OFFERS.privateOnly],
        [{ kind: 'aNewKind' }, undefined],
    ])('takes the offer %o of a changed offer', (offer, taken) => {
        const reaction = reactionTo(refused({ code: 'OFFER_CHANGED', details: { offer } }), context);

        expect(reaction).toEqual({ kind: 'offerChanged', offer: taken, reread: true });
    });

    it('asks the age once, then reads as a check that could not run', () => {
        const error = refused({ code: 'AGE_CONFIRM_NEEDED' });

        expect(reactionTo(error, context)).toEqual({ kind: 'askAge', reread: false });
        expect(reactionTo(error, { ...context, ageAsked: true })).toEqual({
            kind: 'say',
            notice: { kind: 'checkUnavailable', of: version },
            reread: false,
        });
    });

    it('says when the allowance opens, and that the private places are full', () => {
        const resetsAt = '2027-01-02T00:00:00.000Z';

        expect(reactionTo(new ImportQuotaExceededError(resetsAt), context)).toHaveProperty('notice', {
            kind: 'allowance',
            resetsAt,
        });
        expect(reactionTo(new PrivateSlotsFullError(3, 3), context)).toEqual({ kind: 'slotsFull', reread: false });
    });

    it.each([
        ['publish', 'publishNoAnswer'],
        ['start', 'notSent'],
        ['keepPrivate', 'notSent'],
        ['cancel', 'notSent'],
        ['delete', 'notSent'],
    ] as const)('any other failure of %s is %s, and everything is read again', (command, kind) => {
        const reaction = reactionTo(new ServiceUnreachableError('down'), { ...context, command });

        expect(reaction).toMatchObject({ reread: true, notice: { kind, of: version } });
    });

    it('says that a save failed', () => {
        expect(reactionTo(new Error('no'), { ...context, command: 'save' })).toHaveProperty('notice', {
            kind: 'saveFailed',
        });
    });

    // Two lines of one food stay two lines: the server names each place.
    const privateLines = [
        { foodId: 'food-1', sortOrder: 0 },
        { foodId: 'food-1', sortOrder: 3 },
    ];

    it('names every private food of a refused publish, as a refusal and not as a lost answer', () => {
        expect(reactionTo(new PrivateFoodsOnPublicRecipeError(privateLines), context)).toEqual({
            kind: 'say',
            notice: { kind: 'privateFoods', lines: privateLines, of: version },
            reread: false,
        });
    });

    it('names them at a start too, where there is no version yet', () => {
        const reaction = reactionTo(new PrivateFoodsOnPublicRecipeError(privateLines), {
            ...context,
            command: 'start',
            version: undefined,
        });

        expect(reaction).toEqual({
            kind: 'say',
            notice: { kind: 'privateFoods', lines: privateLines },
            reread: false,
        });
    });

    it('never calls an illegal body a publish with no answer', () => {
        const error = new InvalidRequestError('publishPublicVersion', new Error('no'));

        expect(reactionTo(error, context)).toMatchObject({ notice: { kind: 'notSent' } });
    });
});
