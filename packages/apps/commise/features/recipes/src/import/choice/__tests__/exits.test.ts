/** Every page's buttons and the one command behind each. The expected rows are literals in `choiceTables`. */
import { describe, expect, it } from 'vitest';

import { JOB_ID, makeReadyJob, OFFERS } from '../__fixtures__/choiceFacts.js';
import { EXIT_ROWS } from '../__fixtures__/choiceTables.js';
import type { ExitRow } from '../__fixtures__/choiceTables.js';
import { asksFirst, exitsOf } from '../exits.js';
import type { ImportChoiceScreen } from '../importChoiceMachine.js';

const version = { jobId: JOB_ID, attempts: 1 };

function screenFor(row: ExitRow): ImportChoiceScreen {
    const held = row.job ? version : null;

    switch (row.page) {
        case 'privateOnly':
        case 'publicExists':
        case 'publicOnly':
            return { kind: 'oneWay', offer: OFFERS[row.page], jobId: row.job ? JOB_ID : null };
        case 'blocked':
        case 'failed':
            return { kind: row.page, version: held, final: row.final ?? false };
        case 'writing':
        case 'budget':
        case 'unknown':
            return { kind: row.page, version };
        case 'review':
            return {
                kind: 'review',
                version,
                job: makeReadyJob(),
                offer: OFFERS.choice,
                edits: null,
                canPublish: true,
            };
        case 'choice':
            return { kind: 'choice', offer: OFFERS.choice };
        case 'deadEnd':
            return { kind: 'deadEnd', offer: OFFERS.deadEnd };
        case 'unreadLines':
            return { kind: 'unreadLines', lines: [] };
        case 'done':
            return { kind: 'done', recipeId: null, replayed: false };
        case 'noChoice':
        case 'loading':
        case 'notLoaded':
        case 'idle':
            return { kind: row.page };
    }
}

describe('exitsOf', () => {
    it.each(EXIT_ROWS)('$page on $path, free place $freeSlot, job $job', (row) => {
        const exits = exitsOf(screenFor(row), {
            path: row.path,
            freeSlot: row.freeSlot,
            hasChoice: row.hasChoice ?? false,
        });
        const shown = Object.fromEntries(
            Object.entries(exits).map(([button, exit]) => {
                const said = exit.announce === null ? '' : `!${exit.announce}`;

                return [button, `${exit.command}>${exit.landing}${said}`];
            }),
        );

        expect(shown).toEqual(row.exits);
    });

    it.each([
        ['back', true],
        ['retry', true],
        ['keepPrivate', true],
        ['stop', true],
        ['discard', false],
        ['done', false],
        ['saveCopy', false],
        ['close', false],
    ] as const)('%s asks first when there are edits: %s', (button, asks) => {
        expect(asksFirst(button)).toBe(asks);
    });
});
