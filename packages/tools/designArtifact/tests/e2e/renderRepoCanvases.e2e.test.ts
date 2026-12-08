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
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { z } from 'zod';

import { measureBoardLayout, readAboutDialogs } from './boardLayoutChecks.js';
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
// A Map, so a name with no exception reads as undefined in the types as it does at run time.
const NO_ACTION_AREA: ReadonlyMap<string, string> = new Map(Object.entries(boardSets.noActionArea));
const NO_DEVICE_FRAME: ReadonlyMap<string, string> = new Map(Object.entries(boardSets.noDeviceFrame));

// The mobile canvas draws every screen inside a device frame.
const DEVICE_FRAME_CANVAS = 'recipeDetailMobile';

const origin = inject('repoCanvasOrigin');

/**
 * Loads one board and waits until the runtime has rendered it.
 *
 * @sideEffect Navigates the page.
 */
async function renderBoard(page: Page, folder: string, file: string, theme: string, problems: string[]): Promise<void> {
    await page.goto(`${origin}/canvases/${folder}/${file}?theme=${theme}`);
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
            throw new Error(`the board never finished rendering: ${String(error)}\n${problems.join('\n')}`, {
                cause: error,
            });
        });
}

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

    // A fixture board with a known defect, so the credit check is proved to fire (and to stay quiet) on its own.
    describe('the credit check on a fixture board', () => {
        const board = (outside: string): string => `
            <div class="rd">
                <p class="creditLine">Written by Commise</p>
                <button class="helpBtn" aria-controls="about" aria-expanded="false" aria-label="About">?</button>
                ${outside}
                <div id="about" role="dialog" hidden><p>Based on  a recipe
                    shared under a licence.</p></div>
            </div>`;

        const creditOf = async (html: string): Promise<readonly string[]> => {
            const context = await browser.newContext();

            try {
                const page = await context.newPage();
                await page.setContent(html);

                const { lines } = await readAboutDialogs(page);

                return (await measureBoardLayout(page, lines)).credit;
            } finally {
                await context.close();
            }
        };

        it('finds a details line outside its dialog when its whitespace differs from the dialog copy', async () => {
            const credit = await creditOf(board('<p>Based on   a recipe\n shared under a licence.</p>'));

            expect(credit).toContain('an About dialog line outside a dialog: Based on a recipe shared under a licence');
        });

        it('finds nothing on a board that keeps the line in its dialog', async () => {
            expect(await creditOf(board(''))).toEqual([]);
        });
    });

    // The overlap check compares painted boxes. Fixtures prove it still names a real overlap and ignores a control that a
    // clipping ancestor cuts off (a page scrolled inside a figure); swapping paintedBox for box turns the second red.
    describe('the overlap check on a fixture board', () => {
        const board = (clip: string): string => `
            <div class="rd">
                <button aria-label="First" style="display:block;width:100px;height:40px">First</button>
                <div style="${clip}height:20px;margin-top:60px">
                    <button aria-label="Second" style="display:block;width:100px;height:40px;transform:translateY(-90px)">Second</button>
                </div>
            </div>`;

        const overlapOf = async (html: string): Promise<readonly string[]> => {
            const context = await browser.newContext();

            try {
                const page = await context.newPage();
                await page.setContent(html);

                return (await measureBoardLayout(page, [])).overlap;
            } finally {
                await context.close();
            }
        };

        it('names two controls whose painted boxes intersect', async () => {
            expect(await overlapOf(board(''))).toEqual(['First / Second']);
        });

        it('ignores a control that an overflow-hidden parent cuts off the painted page', async () => {
            expect(await overlapOf(board('overflow:hidden;'))).toEqual([]);
        });
    });

    // Each remaining check is proved on a defective fixture it must name and a clean one it must leave alone. A check
    // stubbed to return [] fails the defective case; a check that flags everything fails the clean one.
    describe('each layout check on a fixture board', () => {
        const device = (inside: string): string =>
            `<div class="nv-device"><div class="nv-status" style="height:20px">9:41</div>${inside}</div>`;
        const help = (expanded: string): string => `
            <div class="rd">
                <p class="creditLine">Written by Commise</p>
                <button class="helpBtn" aria-controls="d" aria-expanded="${expanded}" aria-label="About">?</button>
                <div id="d" role="dialog" hidden><p>About</p></div>
            </div>`;

        const cases: readonly {
            readonly check: string;
            readonly field: 'labels' | 'rows' | 'gaps' | 'inset' | 'below' | 'credit';
            readonly defective: string;
            readonly found: readonly string[];
            readonly clean: string;
        }[] = [
            {
                check: 'a wrapped action label',
                field: 'labels',
                defective:
                    '<div class="rd"><a href="#" class="startCook" style="display:block;width:40px">Continue cooking</a></div>',
                found: ['Continue cooking'],
                clean: '<div class="rd"><a href="#" class="startCook" style="display:block;width:300px">Continue cooking</a></div>',
            },
            {
                check: 'an action label that wraps without overflowing',
                field: 'labels',
                defective:
                    '<div class="rd"><a href="#" class="startCook" style="display:block;width:90px">Continue cooking</a></div>',
                found: ['Continue cooking'],
                clean: '<div class="rd"><a href="#" class="startCook" style="display:block;width:300px">Continue cooking</a></div>',
            },
            {
                check: 'an action label that overflows without wrapping',
                field: 'labels',
                defective:
                    '<div class="rd"><a href="#" class="startCook" style="display:block;width:40px;white-space:nowrap">Continue cooking</a></div>',
                found: ['Continue cooking'],
                clean: '<div class="rd"><a href="#" class="startCook" style="display:block;width:300px;white-space:nowrap">Continue cooking</a></div>',
            },
            {
                check: 'a credit line with no help button',
                field: 'credit',
                defective: '<div class="rd"><p class="creditLine">Written by Commise</p></div>',
                found: ['a credit line with no help button'],
                clean: help('false'),
            },
            {
                check: 'a wrapped action row',
                field: 'rows',
                defective:
                    '<div class="rd"><div class="quietRow" style="display:flex;flex-wrap:wrap"><a href="#" style="width:100%">Edit</a><a href="#" style="width:100%">Sun</a></div></div>',
                found: ['Edit | Sun'],
                clean: '<div class="rd"><div class="quietRow" style="display:flex"><a href="#">Edit</a><a href="#">Sun</a></div></div>',
            },
            {
                check: 'an inline zero gap over a class gap',
                field: 'gaps',
                defective: '<style>.g{display:flex;gap:8px}</style><div class="g" style="gap:0"><i>a</i><i>b</i></div>',
                found: ['g'],
                clean: '<style>.g{display:flex;gap:8px}</style><div class="g"><i>a</i><i>b</i></div>',
            },
            {
                check: 'a device frame with no status bar',
                field: 'inset',
                defective: '<div class="nv-device"><div class="rd"><div class="topBar">Bar</div></div></div>',
                found: ['a device frame with no .nv-status'],
                clean: device('<div class="rd"><div class="topBar">Bar</div></div>'),
            },
            {
                check: 'a top bar offset from the status bar',
                field: 'inset',
                defective: device('<div class="rd"><div class="topBar" style="margin-top:10px">Bar</div></div>'),
                found: ["the top bar's content starts 10 px below the status bar"],
                clean: device('<div class="rd"><div class="topBar">Bar</div></div>'),
            },
            {
                check: 'content far under the top bar',
                field: 'below',
                defective: device(
                    '<div class="rd"><div class="topBar" style="height:30px">Bar</div><p style="margin-top:40px">Body</p></div>',
                ),
                found: ['content starts 40 px under the top bar'],
                clean: device(
                    '<div class="rd"><div class="topBar" style="height:30px">Bar</div><p style="margin-top:8px">Body</p></div>',
                ),
            },
            {
                check: 'a help button that says expanded over a closed dialog',
                field: 'credit',
                defective: help('true'),
                found: ['help button aria-expanded="true", dialog open: false'],
                clean: help('false'),
            },
        ];

        const layoutOf = async (html: string, field: (typeof cases)[number]['field']): Promise<readonly string[]> => {
            const context = await browser.newContext();

            try {
                const page = await context.newPage();
                await page.setContent(html);

                return (await measureBoardLayout(page, []))[field];
            } finally {
                await context.close();
            }
        };

        it.each(cases)('names $check', async ({ field, defective, found }) => {
            expect(await layoutOf(defective, field)).toEqual(found);
        });

        it.each(cases)('leaves a clean board alone: $check', async ({ field, clean }) => {
            expect(await layoutOf(clean, field)).toEqual([]);
        });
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

        // The lines and ids of every About dialog this canvas draws, read from the boards that draw one open.
        const about = { ids: new Set<string>(), lines: [] as string[] };

        beforeAll(async () => {
            if (!LAYOUT_CHECKED_CANVASES.has(canvas.id)) {
                return;
            }

            const openBoards = Object.entries(boards).filter(([file]) =>
                readFileSync(join(CANVASES_ABS_DIR, canvas.folder, 'project', file), 'utf8').includes('role="dialog"'),
            );

            for (const [file, { w, h }] of openBoards) {
                const { page, problems } = await openRecordedPage(browser, 'light', w, h);

                try {
                    await renderBoard(page, canvas.folder, file, 'light', problems);
                    const found = await readAboutDialogs(page);

                    found.ids.forEach((id) => about.ids.add(id));
                    about.lines.push(...found.lines);
                } finally {
                    await page.context().close();
                }
            }

            // With no About dialog read, the line check below could only pass.
            if (about.lines.length === 0) {
                throw new Error(`${canvas.id}: no board draws an About dialog a help button opens`);
            }
        });

        describe.each(Object.entries(boards))('%s', (file, { w, h }) => {
            it.each(THEMES)('renders in %s', async (theme) => {
                const { page, problems } = await openRecordedPage(browser, theme, w, h);

                try {
                    await renderBoard(page, canvas.folder, file, theme, problems);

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
                        const layout = await measureBoardLayout(page, about.lines);

                        expect.soft(layout.overlap, 'controls that overlap').toEqual([]);
                        expect.soft(layout.labels, 'action labels that wrap or clip').toEqual([]);
                        expect.soft(layout.rows, 'action rows that wrap').toEqual([]);
                        expect.soft(layout.gaps, 'an inline zero gap over a class gap').toEqual([]);
                        expect.soft(layout.inset, 'top bar not at the status bar').toEqual([]);
                        expect.soft(layout.below, 'a blank band under the top bar').toEqual([]);
                        expect.soft(layout.credit, 'the credit details stay in their dialog (C3)').toEqual([]);
                        expect
                            .soft(
                                layout.helpTargets.filter((id) => !about.ids.has(id)),
                                'help buttons whose dialog no board in the canvas draws',
                            )
                            .toEqual([]);
                        expect.soft(layout.plainAddToPlan, 'Add to plan drawn as anything but the pill').toBe(0);

                        const name = file.replace(/\.dc\.html$/, '');
                        const reason = NO_ACTION_AREA.get(name);

                        // Both ways, so an exception that is no longer true fails as well as a board that lost its row.
                        expect
                            .soft(layout.hasActions, reason ?? 'every screen draws the action area (RD2)')
                            .toBe(reason === undefined);

                        if (canvas.id === DEVICE_FRAME_CANVAS) {
                            expect
                                .soft(layout.device, NO_DEVICE_FRAME.get(name) ?? 'a device frame')
                                .toBe(!NO_DEVICE_FRAME.has(name));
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
