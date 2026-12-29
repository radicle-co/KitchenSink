/**
 * Where an erasure stands, worked out from every attempt of one cook, oldest first: may the recipe choice still be
 * made, is the first try running, or did the recipe step pass at some time. And how often the page has to say that the
 * sign-out failed.
 */
import { describe, expect, it } from 'vitest';

import { ErasureStepError, type ErasurePress, type ErasureStep } from '../../erasureSequence.js';
import { erasureClosingsOf, erasureProgressOf, type ErasureAttempt } from '../erasureProgress.js';

const press = (id: string): ErasurePress => ({
    confirmationPhrase: 'ERASE MY DATA',
    publishRecipeIds: [id],
    shown: { state: 'failed' },
});

const failed = (step: ErasureStep, id: string): ErasureAttempt => ({
    status: 'error',
    error: new ErasureStepError(step, new Error('down')),
    variables: press(id),
});
const running = (id: string): ErasureAttempt => ({ status: 'pending', error: null, variables: press(id) });
const succeeded = (id: string): ErasureAttempt => ({ status: 'success', error: null, variables: press(id) });

const choosing = { phase: 'choosing' };
const firstTry = (id: string) => ({ phase: 'firstTry', sent: press(id) });
const accepted = (id: string, stillRunning: boolean) => ({ phase: 'accepted', sent: press(id), running: stillRunning });

describe('erasureProgressOf', () => {
    it.each<[string, readonly ErasureAttempt[], object]>([
        ['no attempt', [], choosing],
        ['the first try runs, or is paused', [running('a')], firstTry('a')],
        ['a success counts as running', [succeeded('a')], firstTry('a')],
        ['the recipe step failed', [failed('recipes', 'a')], choosing],
        ['a second try runs, none accepted', [failed('recipes', 'a'), running('b')], firstTry('b')],
        ['a second try succeeded, none accepted', [failed('recipes', 'a'), succeeded('b')], firstTry('b')],
        ['the account step failed', [failed('account', 'a')], accepted('a', false)],
        ['only the sign-out failed', [failed('exit', 'a')], accepted('a', false)],
        ['a retry runs', [failed('account', 'a'), running('b')], accepted('a', true)],
        ['a retry succeeded', [failed('account', 'a'), succeeded('b')], accepted('a', true)],
        ['a retry fails at the recipe step', [failed('account', 'a'), failed('recipes', 'b')], accepted('a', false)],
        ['the first accepted choice stays', [failed('account', 'a'), failed('account', 'b')], accepted('a', false)],
        ['accepted after a failed recipe step', [failed('recipes', 'a'), failed('account', 'b')], accepted('b', false)],
    ])('%s', (_name, attempts, expected) => {
        expect(erasureProgressOf(attempts)).toEqual(expected);
    });
});

describe('erasureClosingsOf', () => {
    it.each<[string, readonly ErasureAttempt[], number]>([
        ['no attempt', [], 0],
        ['failures before the sign-out', [failed('recipes', 'a'), failed('account', 'a')], 0],
        ['one failed sign-out', [failed('account', 'a'), failed('exit', 'a')], 1],
        ['a later failure at the recipe step', [failed('exit', 'a'), failed('recipes', 'a')], 2],
        ['a later failure at the account step', [failed('exit', 'a'), failed('account', 'a')], 2],
        ['a later try that still runs', [failed('exit', 'a'), running('a')], 1],
    ])('%s', (_name, attempts, expected) => {
        expect(erasureClosingsOf(attempts)).toBe(expected);
    });
});
