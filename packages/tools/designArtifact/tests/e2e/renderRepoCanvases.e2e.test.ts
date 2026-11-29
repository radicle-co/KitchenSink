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
import { CANVASES_ABS_DIR, selectedRepoCanvases } from './selectedRepoCanvases.js';

const THEMES = ['light', 'dark'] as const;

const canvasJsonSchema = z.object({ boards: z.record(z.string(), z.object({ w: z.number(), h: z.number() })) });

const selected = selectedRepoCanvases(process.env['CANVASES']);

// The canvases redrawn to the layout checks (recipeDetailCanvasFixes D14a). A canvas joins this list in the PR that
// redraws it, so a check never runs on boards nobody has fixed yet.
const LAYOUT_CHECKED_CANVASES: ReadonlySet<string> = new Set(['recipeDetailMobile', 'recipeDetailWeb']);

// Signed out (DD35), a reader can cook but cannot plan, so these boards draw Start cooking and no Add to plan (RD3).
const SIGNED_OUT_BOARDS: ReadonlySet<string> = new Set([
    'RecipePublicVersionReportSignInIphone390.dc.html',
    'RecipePublicVersionReportSignInAndroid384.dc.html',
    'RecipePublicVersionReportSignInWeb1280.dc.html',
    'RecipePublicVersionReportSignInWeb390.dc.html',
]);

// The States boards stack signed-out excerpts of the page (a caption over each panel), so none draws Add to plan.
const SIGNED_OUT_EXCERPTS: ReadonlySet<string> = new Set([
    'RecipePublicVersionStatesIphone390.dc.html',
    'RecipePublicVersionStatesWeb1280.dc.html',
    'RecipePublicVersionStatesWeb390.dc.html',
]);

const origin = inject('repoCanvasOrigin');

let browser: Browser;

beforeAll(async () => {
    browser = await chromium.launch();
});

afterAll(async () => {
    await browser.close();
});

describe('repo canvases', () => {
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

                        if (SIGNED_OUT_BOARDS.has(file)) {
                            expect.soft(layout.startCooks, 'signed out: Start cooking').toBeGreaterThan(0);
                            expect.soft(layout.addToPlan, 'signed out: no Add to plan').toBe(0);
                        } else if (SIGNED_OUT_EXCERPTS.has(file)) {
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
