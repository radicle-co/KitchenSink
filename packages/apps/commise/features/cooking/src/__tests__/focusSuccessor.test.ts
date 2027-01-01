/**
 * @module focusSuccessor tests — one row for each line of the table: which control takes the place of one that left.
 */
import { describe, expect, it } from 'vitest';

import {
    COOKING_DONE_TITLE_FOCUS_ID,
    COOKING_FORWARD_FOCUS_ID,
    timerCancelFocusId,
    timerPrimaryFocusId,
} from '../cookingFocusIds.js';
import { focusSuccessor, type FocusPage } from '../focusSuccessor.js';
import {
    TIMER_FINISH_FOCUS_ID,
    TIMER_SECTION_FOCUS_ID,
    TIMER_START_FOCUS_ID,
    TIMER_STARTED_FOCUS_ID,
    TIMER_TRAY_HEADING_FOCUS_ID,
} from '../timerSection/timerFocusIds.js';

const PAGE: FocusPage = { question: false, finished: false, section: 'none', rows: [], offer: 'none' };
const open = (kind: 'running' | 'paused' | 'cancelled') => ({ section: 'open', rows: [{ id: 'a', kind }] }) as const;
const OPEN = open('running');

describe('focusSuccessor', () => {
    it.each<[string, string | null, Partial<FocusPage>, string]>([
        [
            'the forward button keeps its place',
            COOKING_FORWARD_FOCUS_ID,
            { section: 'closed' },
            COOKING_FORWARD_FOCUS_ID,
        ],
        ['a refused started line gives Start', TIMER_STARTED_FOCUS_ID, { offer: 'start' }, TIMER_START_FOCUS_ID],
        ['a used Start gives the started line', TIMER_START_FOCUS_ID, { offer: 'started' }, TIMER_STARTED_FOCUS_ID],
        ['a row’s control stays in its row', timerPrimaryFocusId('a'), OPEN, timerPrimaryFocusId('a')],
        ['a paused row’s Cancel stays a Cancel', timerCancelFocusId('a'), open('paused'), timerCancelFocusId('a')],
        ['a cancelled row has Undo only', timerCancelFocusId('a'), open('cancelled'), timerPrimaryFocusId('a')],
        [
            'the question leaves a row’s control',
            timerPrimaryFocusId('a'),
            { ...OPEN, question: true },
            timerPrimaryFocusId('a'),
        ],
        ['a row that went gives the heading', timerPrimaryFocusId('b'), OPEN, TIMER_TRAY_HEADING_FOCUS_ID],
        ['the question', COOKING_FORWARD_FOCUS_ID, { ...OPEN, question: true }, TIMER_FINISH_FOCUS_ID],
        ['an open section', null, OPEN, TIMER_TRAY_HEADING_FOCUS_ID],
        ['a closed section', null, { section: 'closed' }, TIMER_SECTION_FOCUS_ID],
        ['the end page', null, { finished: true, offer: 'start' }, COOKING_DONE_TITLE_FOCUS_ID],
        ['a step that offers Start', null, { offer: 'start' }, TIMER_START_FOCUS_ID],
        ['anything else', TIMER_STARTED_FOCUS_ID, {}, COOKING_FORWARD_FOCUS_ID],
    ])('%s', (_name, lost, page, expected) => {
        expect(focusSuccessor(lost, { ...PAGE, ...page })).toBe(expected);
    });
});
