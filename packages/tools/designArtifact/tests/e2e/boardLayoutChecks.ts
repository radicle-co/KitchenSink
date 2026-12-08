/**
 * @module boardLayoutChecks — the layout checks D14 adds to the repo-canvas render (recipeDetailCanvasFixes, U1). One
 * function runs inside the rendered board and reports, by name, every board defect the owner's canvas comments of
 * 2026-11-28 named, so a redrawn board can be proved and a regression found:
 *
 * - `overlap`: two visible controls of one layer whose painted boxes intersect (the scrolled iPhone top bar). A box is
 *   cut by every ancestor that clips its overflow, so a control scrolled out of a figure does not count.
 * - `labels`: an action-row control whose label wraps or is clipped.
 * - `rows`: an action row whose items do not sit on one line (Android 384's wrapped `quietActs`).
 * - `gaps`: an element whose inline zero gap overrides a class gap (the iPad columns that touch).
 * - `inset`: a device-frame top bar whose content does not start at the status bar (the doubled inset), or a device
 *   frame with no status bar, so the check cannot pass by finding nothing.
 * - `addToPlan`, `startCooks`, `hasActions`: how many "Add to plan" and Start cooking controls sit inside the
 *   board's box, and whether it draws an action area at all.
 * - `below`: in a device frame, a top bar whose next painted content starts more than 24 px under it (the blank
 *   band of the scrolled phone boards, moved from inside the bar to under it).
 * - `credit`: on a board with the "Written by Commise" line, a details line (AI, source, licence) visible outside a
 *   dialog, or a help button whose `aria-expanded` disagrees with whether its dialog is open (the owner's C3).
 * - `plainAddToPlan`: an "Add to plan" control that is not the pill (RD2's emphasis).
 * - `helpTargets`: the dialog id each help button points at, so the spec can ask whether some board draws it.
 * - `device`, `topBars`: whether the board draws a device frame, and how many `.rd .topBar` it draws, so a board that
 *   loses either cannot pass the `inset` check by finding nothing.
 *
 * `overlap` compares controls only within one positioned layer, so it does not see two controls in different
 * absolute, fixed or sticky layers that cover each other. `labels` reads every text node inside a control as one
 * label, so a control with two text children is judged on their lines together.
 *
 * The credit check takes its forbidden lines two ways: a pattern over today's wording, and the lines the About
 * dialogs of the same canvas actually draw ({@link readAboutDialogs}), so a reworded details line is still caught.
 *
 * Each check is its own function, serialised into the page by Playwright, so none reads anything from this module's
 * scope. They share three small helpers (`box`, `visible`, `nameOf`) through one kit that {@link installBoardKit}
 * puts on the page's `globalThis`; {@link measureBoardLayout} installs it and runs the checks in turn.
 */

import type { Page } from 'playwright-core';

/** What {@link measureBoardLayout} finds on one rendered board. */
export interface BoardLayout {
    readonly overlap: readonly string[];
    readonly labels: readonly string[];
    readonly rows: readonly string[];
    readonly gaps: readonly string[];
    readonly inset: readonly string[];
    readonly addToPlan: number;
    readonly startCooks: number;
    readonly hasActions: boolean;
    readonly below: readonly string[];
    readonly credit: readonly string[];
    readonly plainAddToPlan: number;
    readonly helpTargets: readonly string[];
    readonly device: boolean;
    readonly topBars: number;
}

/**
 * The helpers every check shares. They live on the page, because a serialised function cannot import. The checks are
 * private to this module and {@link measureBoardLayout} installs the kit before it runs any of them, so the global is
 * always there when a check reads it.
 */
interface BoardKit {
    readonly box: (e: Element) => DOMRect;
    readonly visible: (e: Element) => boolean;
    readonly nameOf: (e: Element) => string;
    /** A text with its runs of whitespace folded to single spaces: the one form every comparison uses. */
    readonly lineOf: (text: string) => string;
    /** The visible controls of the board. */
    readonly controls: () => Element[];
}

declare global {
    var boardKit: BoardKit;
}

/**
 * Puts the shared helpers on the page. Runs in the browser (`page.evaluate`).
 *
 * @sideEffect Sets `globalThis.boardKit`.
 */
function installBoardKit(): void {
    const box = (e: Element): DOMRect => e.getBoundingClientRect();

    const visible = (e: Element): boolean => {
        const b = box(e);
        const style = getComputedStyle(e);

        return (
            b.width >= 1 &&
            b.height >= 1 &&
            style.visibility !== 'hidden' &&
            style.display !== 'none' &&
            e.closest('[aria-hidden="true"]') === null
        );
    };

    const lineOf = (text: string): string => text.replace(/\s+/g, ' ').trim();

    const nameOf = (e: Element): string => lineOf(e.getAttribute('aria-label') ?? e.textContent).slice(0, 40);

    const controls = (): Element[] =>
        [...document.querySelectorAll('a[href], button, [role="button"], [role="switch"], input, textarea')].filter(
            visible,
        );

    globalThis.boardKit = { box, visible, nameOf, lineOf, controls };
}

/** Two visible controls of one positioned layer whose painted boxes intersect. Runs in the browser. */
function findOverlaps(): string[] {
    const { box, nameOf, controls } = globalThis.boardKit;

    // The part of a control that paints: its box cut by every ancestor that clips its overflow. A page scrolled inside
    // a figure keeps its off-screen controls in the layout, and their boxes lie over the next figure without painting.
    const paintedBox = (e: Element): { left: number; top: number; right: number; bottom: number } => {
        const b = box(e);
        let { left, top, right, bottom } = b;

        for (let a = e.parentElement; a !== null; a = a.parentElement) {
            const style = getComputedStyle(a);

            if (style.overflowX !== 'visible' || style.overflowY !== 'visible') {
                const c = box(a);
                left = Math.max(left, c.left);
                top = Math.max(top, c.top);
                right = Math.min(right, c.right);
                bottom = Math.min(bottom, c.bottom);
            }
        }

        return { left, top, right, bottom };
    };

    // Controls are compared only within one positioned layer: a sheet or menu drawn over the page is meant to cover it.
    const layerOf = (e: Element): Element => {
        for (let a = e.parentElement; a !== null; a = a.parentElement) {
            const position = getComputedStyle(a).position;

            if (position === 'absolute' || position === 'fixed' || position === 'sticky') {
                return a;
            }
        }

        return document.documentElement;
    };

    const all = controls();
    const found: string[] = [];

    for (const [i, a] of all.entries()) {
        for (const b of all.slice(i + 1)) {
            // A tab bar or sidebar is drawn over the scrolled page by design; the check is about the page's controls.
            const skip =
                a.contains(b) ||
                b.contains(a) ||
                layerOf(a) !== layerOf(b) ||
                a.closest('nav') !== null ||
                b.closest('nav') !== null;

            const p = paintedBox(a);
            const q = paintedBox(b);
            const width = Math.min(p.right, q.right) - Math.max(p.left, q.left);
            const height = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);

            if (!skip && width > 1 && height > 1) {
                found.push(`${nameOf(a)} / ${nameOf(b)}`);
            }
        }
    }

    return found;
}

/** Action-row controls whose label wraps or is clipped. Runs in the browser. */
function findWrappedLabels(): string[] {
    const { visible, nameOf } = globalThis.boardKit;
    const found: string[] = [];
    const actionControls = document.querySelectorAll(
        '.rd .startCook, .rd .planPill, .rd .quietActs > *, .rd .quietRow > *, .rd .btnPair > *',
    );

    for (const control of [...actionControls].filter(visible)) {
        // The line boxes of the label's own text: one starting below another's middle means the label wrapped.
        const lines: DOMRect[] = [];
        const walker = document.createTreeWalker(control, NodeFilter.SHOW_TEXT);

        for (let text = walker.nextNode(); text !== null; text = walker.nextNode()) {
            if ((text.textContent ?? '').trim() !== '') {
                const range = document.createRange();
                range.selectNodeContents(text);
                lines.push(...[...range.getClientRects()].filter((rect) => rect.width > 0));
            }
        }

        const wrapped = lines.some((x) => lines.some((y) => y.top >= x.bottom - x.height / 2));

        if (wrapped || control.scrollWidth > control.clientWidth + 1) {
            found.push(nameOf(control));
        }
    }

    return found;
}

/** Action rows whose items do not sit on one line. Runs in the browser. */
function findWrappedRows(): string[] {
    const { box, visible, nameOf } = globalThis.boardKit;
    const found: string[] = [];

    for (const row of [...document.querySelectorAll('.rd .quietActs, .rd .quietRow')].filter(visible)) {
        const items = [...row.children].filter(visible);
        const [first] = items;

        if (items.length > 1 && items.some((x) => box(x).top >= box(first).bottom - 0.5)) {
            found.push(items.map(nameOf).join(' | '));
        }
    }

    return found;
}

/**
 * Elements whose inline zero gap overrides a class gap. Runs in the browser.
 *
 * @sideEffect Removes and restores each inline `gap` for a moment, to read the class value under it.
 */
function findInlineZeroGaps(): string[] {
    const found: string[] = [];

    for (const e of document.querySelectorAll<HTMLElement>('[style*="gap"]')) {
        const before = Number.parseFloat(getComputedStyle(e).columnGap) || 0;
        const saved = e.getAttribute('style') ?? '';

        e.style.removeProperty('gap');
        e.style.removeProperty('column-gap');
        e.style.removeProperty('row-gap');

        const after = Number.parseFloat(getComputedStyle(e).columnGap) || 0;

        e.setAttribute('style', saved);

        if (before < 1 && after >= 1) {
            found.push(e.getAttribute('class') ?? '');
        }
    }

    return found;
}

/** A device-frame top bar whose content does not start at the status bar, or a frame with no status bar. */
function findInsetDefects(): string[] {
    const { box } = globalThis.boardKit;
    const device = document.querySelector('.nv-device');
    const found: string[] = [];

    if (device === null) {
        return found;
    }

    const status = device.querySelector('.nv-status');

    if (status === null) {
        return ['a device frame with no .nv-status'];
    }

    for (const bar of document.querySelectorAll('.rd .topBar')) {
        const top = box(bar).top + Number.parseFloat(getComputedStyle(bar).paddingTop);
        const below = Math.round(top - box(status).bottom);

        if (Math.abs(below) > 1) {
            found.push(`the top bar's content starts ${String(below)} px below the status bar`);
        }
    }

    return found;
}

/** In a device frame, a top bar whose next painted content starts more than 24 px under it. Runs in the browser. */
function findBlankBands(): string[] {
    const { box, visible } = globalThis.boardKit;
    const found: string[] = [];

    if (document.querySelector('.nv-device') === null) {
        return found;
    }

    for (const bar of [...document.querySelectorAll('.rd .topBar')].filter(visible)) {
        const bottom = box(bar).bottom;
        const tops = [...document.querySelectorAll('.rd *')]
            // A leaf or a control: a control's own text may sit in aria-hidden spans, as the pinned pill's does.
            .filter(
                (e) =>
                    !bar.contains(e) &&
                    !e.contains(bar) &&
                    (e.children.length === 0 || e.matches('a[href], button')) &&
                    visible(e),
            )
            .map((e) => box(e).top)
            .filter((top) => top >= bottom - 1);
        const first = Math.min(...tops);

        if (Number.isFinite(first) && first - bottom > 24) {
            found.push(`content starts ${String(Math.round(first - bottom))} px under the top bar`);
        }
    }

    return found;
}

/** Text of a details line (AI, source, licence) visible outside a dialog, by today's wording. Runs in the browser. */
function findDetailsOutsideDialog(): string[] {
    const { visible } = globalThis.boardKit;
    const found: string[] = [];

    if (document.querySelector('.rd .creditLine') === null) {
        return found;
    }

    const details = /with AI|Based on a recipe|shared under|Not affiliated/;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);

    for (let text = walker.nextNode(); text !== null; text = walker.nextNode()) {
        const parent = text.parentElement;

        if (
            parent !== null &&
            details.test(text.textContent ?? '') &&
            visible(parent) &&
            parent.closest('[role="dialog"]') === null
        ) {
            found.push(`details outside a dialog: ${(text.textContent ?? '').trim().slice(0, 40)}`);
        }
    }

    return found;
}

/**
 * A credit line with no help button, and each line an About dialog of the canvas draws visible outside a dialog.
 * Runs in the browser.
 */
function findCreditDefects(dialogLines: readonly string[]): string[] {
    const { visible, lineOf } = globalThis.boardKit;
    const found: string[] = [];

    if (document.querySelector('.rd .creditLine') === null) {
        return found;
    }

    if (document.querySelector('.rd .helpBtn') === null) {
        found.push('a credit line with no help button');
    }

    const lines = new Set(dialogLines);

    for (const e of document.querySelectorAll('.rd p, .rd li')) {
        const line = lineOf(e.textContent);

        if (lines.has(line) && visible(e) && e.closest('[role="dialog"]') === null) {
            found.push(`an About dialog line outside a dialog: ${line.slice(0, 40)}`);
        }
    }

    return found;
}

/** A help button whose `aria-expanded` disagrees with whether its dialog is open. Runs in the browser. */
function findHelpStateDefects(): string[] {
    const { visible } = globalThis.boardKit;
    const found: string[] = [];

    if (document.querySelector('.rd .creditLine') === null) {
        return found;
    }

    for (const help of document.querySelectorAll('.rd .helpBtn')) {
        const target = document.getElementById(help.getAttribute('aria-controls') ?? '');
        const open = target !== null && visible(target) && target.getAttribute('role') === 'dialog';
        const expanded = help.getAttribute('aria-expanded');

        if ((expanded === 'true') !== open) {
            found.push(`help button aria-expanded="${String(expanded)}", dialog open: ${String(open)}`);
        }
    }

    return found;
}

/** The counts and flags of the board that are not defects in themselves. */
type BoardFacts = Pick<
    BoardLayout,
    'addToPlan' | 'startCooks' | 'hasActions' | 'plainAddToPlan' | 'helpTargets' | 'device' | 'topBars'
>;

/** Counts the action area's controls and the frame facts the spec compares with. Runs in the browser. */
function readBoardFacts(): BoardFacts {
    const { box, visible, nameOf, controls } = globalThis.boardKit;
    const page = box(document.querySelector('.rd') ?? document.body);
    const all = controls();
    const addToPlan = all.filter((c) => {
        const b = box(c);

        return nameOf(c) === 'Add to plan' && b.left >= page.left - 1 && b.right <= page.right + 1;
    }).length;

    return {
        addToPlan,
        startCooks: [...document.querySelectorAll('.rd .startCook')].filter(visible).length,
        hasActions: document.querySelector('.rd .startCook, .rd .quietActs, .rd .quietRow, .rd .btnPair') !== null,
        helpTargets: [...document.querySelectorAll('.rd .helpBtn')].map((b) => b.getAttribute('aria-controls') ?? ''),
        plainAddToPlan: all.filter((c) => nameOf(c) === 'Add to plan' && !c.classList.contains('planPill')).length,
        device: document.querySelector('.nv-device') !== null,
        topBars: document.querySelectorAll('.rd .topBar').length,
    };
}

/**
 * Measures the board the page shows: installs the shared helpers, then runs every check on it.
 *
 * @param page The page with the board rendered.
 * @param dialogLines The text lines the canvas's About dialogs draw (see {@link readAboutDialogs}).
 * @returns The defects found and the action-area facts.
 * @sideEffect Runs scripts in the page; the gap check removes and restores inline gaps.
 */
export async function measureBoardLayout(page: Page, dialogLines: readonly string[]): Promise<BoardLayout> {
    await page.evaluate(installBoardKit);

    const detailsByWording = await page.evaluate(findDetailsOutsideDialog);
    const creditLines = await page.evaluate(findCreditDefects, dialogLines);
    const helpState = await page.evaluate(findHelpStateDefects);

    return {
        overlap: await page.evaluate(findOverlaps),
        labels: await page.evaluate(findWrappedLabels),
        rows: await page.evaluate(findWrappedRows),
        gaps: await page.evaluate(findInlineZeroGaps),
        inset: await page.evaluate(findInsetDefects),
        below: await page.evaluate(findBlankBands),
        // Lines read from the dialogs first, then the wording pattern, then the help-button state.
        credit: [...creditLines, ...detailsByWording, ...helpState],
        ...(await page.evaluate(readBoardFacts)),
    };
}

/** The About dialogs one board draws: their ids and their text lines. */
export interface AboutDialogs {
    readonly ids: readonly string[];
    readonly lines: readonly string[];
}

/**
 * Reads every dialog a help button on the board opens. Installs the shared helpers first, so the lines it returns are
 * folded by the same `lineOf` the credit check compares them with.
 *
 * @param page The page with the board rendered.
 * @returns The ids of those dialogs and the text of each paragraph in them.
 * @sideEffect Runs scripts in the page.
 */
export async function readAboutDialogs(page: Page): Promise<AboutDialogs> {
    await page.evaluate(installBoardKit);

    return page.evaluate(() => {
        const { lineOf } = globalThis.boardKit;
        const opened = [...document.querySelectorAll('.rd .helpBtn')]
            .map((b) => document.getElementById(b.getAttribute('aria-controls') ?? ''))
            .filter((d): d is HTMLElement => d !== null && d.getAttribute('role') === 'dialog');

        return {
            ids: opened.map((d) => d.id),
            lines: opened.flatMap((d) => [...d.querySelectorAll('p, li')].map((p) => lineOf(p.textContent))),
        };
    });
}
