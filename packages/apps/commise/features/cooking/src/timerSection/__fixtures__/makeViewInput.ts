import { cookingMessages } from '../../messages.js';
import { timerSectionMessages } from '../timerSectionMessages.js';
import type { TimerRecipe, TrayRowsInput } from '../trayRows.js';
import { NOW, STEPS } from './makeSectionTimers.js';

export const SOUP: TimerRecipe = { title: 'Soup', steps: STEPS };

export const CRUMBLE: TimerRecipe = { ...SOUP, title: 'Apple crumble' };

const recipes: Readonly<Record<string, TimerRecipe>> = { r1: SOUP, r2: CRUMBLE };

export const makeViewInput = (overrides: Partial<TrayRowsInput> = {}): TrayRowsInput => ({
    state: { timers: [], undo: [] },
    recipeId: 'r1',
    recipeOf: (id) => recipes[id],
    nowMs: NOW,
    copy: timerSectionMessages.en,
    cooking: cookingMessages.en,
    locale: 'en',
    order: undefined,
    refused: new Set(),
    space: { width: 300, scale: 1 },
    language: 'en',
    ...overrides,
});
