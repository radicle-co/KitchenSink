/**
 * The four Home functions over one kept record as the device holds it, read by the record's own parser. The clock then
 * moves to the boundary they answer: the card changes there and not one ms before.
 */
import {
    HOUR,
    T0,
    iso,
    makeCooking,
    makeTimer,
    rawKeptDocument,
    writtenDocument,
} from '@commise/features-recipes/testing/session';
import { stepDigestsOf } from '@kitchensink/cooking-core';
import { describe, expect, it } from 'vitest';

import { makeCookingRecipe } from '../../src/__fixtures__/makeCookingRecipe.js';
import { homeCardOf } from '../../src/home/homeCard.js';
import { homeSessionsOf } from '../../src/home/homeSessions.js';
import { homeTimerLineOf } from '../../src/home/homeTimerLine.js';
import { nextHomeBoundary } from '../../src/home/nextHomeBoundary.js';

const recipe = makeCookingRecipe({
    steps: [
        { stepNumber: 1, instruction: 'Chop the leeks.' },
        { stepNumber: 2, instruction: 'Simmer the soup.' },
    ],
});
const entry = makeCooking({ step: { index: 1, digest: stepDigestsOf(recipe.steps)[1] ?? '' } });

const docWith = (...timers: readonly ReturnType<typeof makeTimer>[]) =>
    writtenDocument(rawKeptDocument({ entries: { r1: entry }, timers }));

const lineAt = (doc: ReturnType<typeof docWith>, nowMs: number) =>
    homeSessionsOf(doc, iso(nowMs)).map((session) =>
        homeTimerLineOf(session.timers, session.recipeId, undefined, nowMs),
    );

/** The boundary the section would set its timeout for. */
const boundaryAt = (doc: ReturnType<typeof docWith>, nowMs: number): number => {
    const next = nextHomeBoundary(homeSessionsOf(doc, iso(nowMs)), nowMs);

    if (next === undefined) {
        throw new Error('no boundary for an open session');
    }

    return next;
};

describe('Home cards over a parsed kept record', () => {
    it('draws the session’s card at the step the record names', () => {
        const [session] = homeSessionsOf(docWith(), iso(T0));
        const card =
            session &&
            homeCardOf({
                entry: session.entry,
                read: { kind: 'ready', recipe, viewerIsOwner: false },
                parked: false,
                online: true,
            });

        expect(card).toEqual({ kind: 'full', stepNumber: 2, stepCount: 2 });
    });

    it('changes the shown minutes at the boundary, down to done, and not 1 ms before', () => {
        const doc = docWith(makeTimer({ endsAt: iso(T0 + 150_000) }));
        const shown: unknown[] = [];
        let now = T0;

        for (let change = 0; change < 3; change += 1) {
            const next = boundaryAt(doc, now);

            expect(lineAt(doc, next - 1)).toEqual(lineAt(doc, now));
            expect(lineAt(doc, next)).not.toEqual(lineAt(doc, now));
            now = next;
            shown.push(lineAt(doc, now)[0]);
        }

        expect(shown).toMatchObject([{ minutes: 2 }, { minutes: 1 }, { form: 'done' }]);
    });

    it('drops the session at the boundary of its 24 hours, and not 1 ms before', () => {
        const doc = docWith();
        const end = boundaryAt(doc, T0);

        expect(end).toBe(T0 + 24 * HOUR);
        expect(homeSessionsOf(doc, iso(end - 1))).toHaveLength(1);
        expect(homeSessionsOf(doc, iso(end))).toHaveLength(0);
    });
});
