/**
 * LOCAL e2e (`docs/CODING_STANDARDS.md` §7.1a): the repo-source canvases, rendered as committed in Chromium in light
 * and dark. No build is involved: each board is the file in `docs/design/canvases/<folder>/project/`, which is what a
 * publish sends.
 *
 * Which canvases: see `selectedRepoCanvases` (`CANVASES=all` is the check before a publish). Their LFS images are
 * fetched by the set-up, and every `<img>` must have loaded.
 *
 * A board's size is the one its `canvas.json` places it at (`boards[file].w` and `.h`). Each board is one `it` per
 * theme, so a failure names the board. Nothing sleeps: the runtime's render (no `<x-import>` left) and
 * `document.fonts.ready` are awaited.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { chromium } from 'playwright-core';
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { z } from 'zod';

import { measureBoardLayout } from './boardLayoutChecks.js';
import { openRecordedPage } from './pageProblems.js';
import { CANVASES_ABS_DIR, REPO_ROOT, selectedRepoCanvases } from './selectedRepoCanvases.js';

const THEMES = ['light', 'dark'] as const;

const canvasJsonSchema = z.object({ boards: z.record(z.string(), z.object({ w: z.number(), h: z.number() })) });

const selected = selectedRepoCanvases(process.env['CANVASES']);

// The canvases redrawn to the layout checks (recipeDetailCanvasFixes D14a). A canvas joins this list in the PR that
// redraws it, so a check never runs on boards nobody has fixed yet. These checks are the lasting contract of the
// redrawn boards: the record script that drew them runs once, and every later edit must still pass them.
const LAYOUT_CHECKED_CANVASES: ReadonlySet<string> = new Set(['recipeDetailMobile', 'recipeDetailWeb']);

// The one list of the layout checks' exceptions, shared with the record script that drew the boards. Each board name
// in a record (`noActionArea`, `noDeviceFrame`) carries the reason it is an exception.
const BOARD_SETS_FILE = join(REPO_ROOT, 'docs/design/canvasScripts/draw20261129RecipeDetailCanvasFixesBoardSets.json');
const boardSetsSchema = z.object({
    // Signed out (DD35), a reader can cook but cannot plan: Start cooking and no Add to plan (RD3).
    signedOut: z.array(z.string()),
    // Signed-out excerpts of the page, a caption over each panel: no Add to plan.
    signedOutExcerpts: z.array(z.string()),
    noActionArea: z.record(z.string(), z.string().min(1)),
    noDeviceFrame: z.record(z.string(), z.string().min(1)),
    // Boards that draw the compact top bar, so the inset check has something to measure.
    topBar: z.array(z.string()),
});
const boardSets = boardSetsSchema.parse(JSON.parse(readFileSync(BOARD_SETS_FILE, 'utf8')));
const SIGNED_OUT_BOARDS: ReadonlySet<string> = new Set(boardSets.signedOut);
const SIGNED_OUT_EXCERPTS: ReadonlySet<string> = new Set(boardSets.signedOutExcerpts);
const TOP_BAR_BOARDS: ReadonlySet<string> = new Set(boardSets.topBar);

// The mobile canvas draws every screen inside a device frame.
const DEVICE_FRAME_CANVAS = 'recipeDetailMobile';

const origin = inject('repoCanvasOrigin');

let browser: Browser;

beforeAll(async () => {
    browser = await chromium.launch();
});

afterAll(async () => {
    await browser.close();
});

describe('repo canvases', () => {
    it('names only boards that exist in a layout-checked canvas', () => {
        const existing = new Set(
            [...LAYOUT_CHECKED_CANVASES].flatMap((folder) =>
                Object.keys(
                    canvasJsonSchema.parse(
                        JSON.parse(readFileSync(join(CANVASES_ABS_DIR, folder, 'project', 'canvas.json'), 'utf8')),
                    ).boards,
                ).map((file) => file.replace(/\.dc\.html$/, '')),
            ),
        );
        const named = [
            ...boardSets.signedOut,
            ...boardSets.signedOutExcerpts,
            ...Object.keys(boardSets.noActionArea),
            ...Object.keys(boardSets.noDeviceFrame),
            ...boardSets.topBar,
        ];

        expect(named.filter((name) => !existing.has(name))).toEqual([]);
    });

    // With nothing selected the suite would hold no test at all, which reads as a failure of the runner. A skip says
    // so by name. Selection itself is covered by selectCanvases.test.ts.
    if (selected.length === 0) {
        it.skip('selected no canvas: no folder or registry entry changed against origin/main', () => undefined);
    }

    describe.each(selected)('$id', (canvas) => {
        const { boards } = canvasJsonSchema.parse(
            JSON.parse(readFileSync(join(CANVASES_ABS_DIR, canvas.folder, 'project', 'canvas.json'), 'utf8')),
        );

        describe.each(Object.entries(boards))('%s', (file, { w, h }) => {
            it.each(THEMES)('renders in %s', async (theme) => {
                const { page, problems } = await openRecordedPage(browser, theme, w, h);

                try {
                    await page.goto(`${origin}/canvases/${canvas.folder}/${file}?theme=${theme}`);
                    await page
                        .waitForFunction(
                            () =>
                                document.querySelector('x-dc') === null &&
                                document.querySelectorAll('x-import').length === 0 &&
                                document.body.innerText.trim().length > 0,
                            undefined,
                            { timeout: 20_000 },
                        )
                        .catch((error: unknown) => {
                            throw new Error(
                                `the board never finished rendering: ${String(error)}\n${problems.join('\n')}`,
                                {
                                    cause: error,
                                },
                            );
                        });

                    const measured = await page.evaluate(async () => {
                        await document.fonts.ready;

                        return {
                            contentHeight: document.documentElement.scrollHeight,
                            contentWidth: document.documentElement.scrollWidth,
                            theme: document.documentElement.dataset['theme'],
                        };
                    });

                    const brokenImages = await page.evaluate(() =>
                        [...document.images]
                            .filter((img) => !img.complete || img.naturalWidth === 0)
                            .map((img) => img.src),
                    );

                    // Soft, so one failed check never hides the other checks of the same board.
                    expect.soft(problems).toEqual([]);
                    expect.soft(brokenImages, 'images that did not load').toEqual([]);
                    expect.soft(measured.theme).toBe(theme);
                    expect.soft(measured.contentWidth, 'content overflows the board sideways').toBeLessThanOrEqual(w);
                    expect
                        .soft(
                            measured.contentHeight,
                            `content is taller than the ${String(h)}px canvas.json places it at`,
                        )
                        .toBeLessThanOrEqual(h);

                    if (LAYOUT_CHECKED_CANVASES.has(canvas.id)) {
                        const layout = await page.evaluate(measureBoardLayout);

                        expect.soft(layout.overlap, 'controls that overlap').toEqual([]);
                        expect.soft(layout.labels, 'action labels that wrap or clip').toEqual([]);
                        expect.soft(layout.rows, 'action rows that wrap').toEqual([]);
                        expect.soft(layout.gaps, 'an inline zero gap over a class gap').toEqual([]);
                        expect.soft(layout.inset, 'top bar not at the status bar').toEqual([]);
                        expect.soft(layout.below, 'a blank band under the top bar').toEqual([]);
                        expect.soft(layout.credit, 'the credit details stay in their dialog (C3)').toEqual([]);
                        expect.soft(layout.plainAddToPlan, 'Add to plan drawn as anything but the pill').toBe(0);

                        const name = file.replace(/\.dc\.html$/, '');
                        const reason = boardSets.noActionArea[name];

                        // Both ways, so an exception that is no longer true fails as well as a board that lost its row.
                        expect
                            .soft(layout.hasActions, reason ?? 'every screen draws the action area (RD2)')
                            .toBe(reason === undefined);

                        if (canvas.id === DEVICE_FRAME_CANVAS) {
                            expect
                                .soft(layout.device, boardSets.noDeviceFrame[name] ?? 'a device frame')
                                .toBe(boardSets.noDeviceFrame[name] === undefined);
                        }

                        if (TOP_BAR_BOARDS.has(name)) {
                            expect
                                .soft(layout.topBars, 'the compact top bar the inset check measures')
                                .toBeGreaterThan(0);
                        }

                        if (SIGNED_OUT_BOARDS.has(name)) {
                            expect.soft(layout.startCooks, 'signed out: Start cooking').toBeGreaterThan(0);
                            expect.soft(layout.addToPlan, 'signed out: no Add to plan').toBe(0);
                        } else if (SIGNED_OUT_EXCERPTS.has(name)) {
                            expect.soft(layout.addToPlan, 'signed-out excerpts: no Add to plan').toBe(0);
                        } else if (layout.hasActions) {
                            expect
                                .soft(layout.startCooks, 'an action area starts with Start cooking')
                                .toBeGreaterThan(0);
                            expect
                                .soft(layout.addToPlan, 'one Add to plan for each Start cooking')
                                .toBe(layout.startCooks);
                        }
                    }
                } finally {
                    await page.context().close();
                }
            });
        });
    });
});
