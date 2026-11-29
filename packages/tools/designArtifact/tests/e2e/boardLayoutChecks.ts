/**
 * @module boardLayoutChecks — the layout checks D14 adds to the repo-canvas render (recipeDetailCanvasFixes, U1). One
 * function runs inside the rendered board and reports, by name, every board defect the owner's canvas comments of
 * 2026-11-28 named, so a redrawn board can be proved and a regression found:
 *
 * - `overlap`: two visible controls of one layer whose boxes intersect (the scrolled iPhone top bar).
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
 * The functions are serialised into the page by Playwright, so they read nothing from this module's scope.
 */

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
 * Measures the board in the current document. Runs in the browser (`page.evaluate`).
 *
 * @returns The defects found and the action-area facts.
 * @sideEffect Removes and restores each inline `gap` for a moment, to read the class value under it.
 */
export function measureBoardLayout(dialogLines: readonly string[]): BoardLayout {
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

    const nameOf = (e: Element): string =>
        (e.getAttribute('aria-label') ?? e.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);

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

    const controls = [
        ...document.querySelectorAll('a[href], button, [role="button"], [role="switch"], input, textarea'),
    ].filter(visible);

    const overlap: string[] = [];

    controls.forEach((a, i) => {
        controls.slice(i + 1).forEach((b) => {
            // A tab bar or sidebar is drawn over the scrolled page by design; the check is about the page's controls.
            const skip =
                a.contains(b) ||
                b.contains(a) ||
                layerOf(a) !== layerOf(b) ||
                a.closest('nav') !== null ||
                b.closest('nav') !== null;

            if (skip) {
                return;
            }

            const p = box(a);
            const q = box(b);
            const width = Math.min(p.right, q.right) - Math.max(p.left, q.left);
            const height = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);

            if (width > 1 && height > 1) {
                overlap.push(`${nameOf(a)} / ${nameOf(b)}`);
            }
        });
    });

    const labels: string[] = [];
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
            labels.push(nameOf(control));
        }
    }

    const rows: string[] = [];

    for (const row of [...document.querySelectorAll('.rd .quietActs, .rd .quietRow')].filter(visible)) {
        const items = [...row.children].filter(visible);
        const first = items[0];

        if (first !== undefined && items.length > 1 && items.some((x) => box(x).top >= box(first).bottom - 0.5)) {
            rows.push(items.map(nameOf).join(' | '));
        }
    }

    const gaps: string[] = [];

    for (const e of document.querySelectorAll<HTMLElement>('[style*="gap"]')) {
        const before = Number.parseFloat(getComputedStyle(e).columnGap) || 0;
        const saved = e.getAttribute('style') ?? '';

        e.style.removeProperty('gap');
        e.style.removeProperty('column-gap');
        e.style.removeProperty('row-gap');

        const after = Number.parseFloat(getComputedStyle(e).columnGap) || 0;

        e.setAttribute('style', saved);

        if (before < 1 && after >= 1) {
            gaps.push(String(e.className));
        }
    }

    const inset: string[] = [];
    const device = document.querySelector('.nv-device');

    if (device !== null) {
        const status = device.querySelector('.nv-status');

        if (status === null) {
            inset.push('a device frame with no .nv-status');
        } else {
            for (const bar of document.querySelectorAll('.rd .topBar')) {
                const top = box(bar).top + Number.parseFloat(getComputedStyle(bar).paddingTop);
                const below = Math.round(top - box(status).bottom);

                if (Math.abs(below) > 1) {
                    inset.push(`the top bar's content starts ${String(below)} px below the status bar`);
                }
            }
        }
    }

    const below: string[] = [];

    if (device !== null) {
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
                below.push(`content starts ${String(Math.round(first - bottom))} px under the top bar`);
            }
        }
    }

    const credit: string[] = [];

    if (document.querySelector('.rd .creditLine') !== null) {
        if (document.querySelector('.rd .helpBtn') === null) {
            credit.push('a credit line with no help button');
        }

        const lines = new Set(dialogLines);

        for (const e of document.querySelectorAll('.rd p, .rd li')) {
            const line = (e.textContent ?? '').replace(/\s+/g, ' ').trim();

            if (lines.has(line) && visible(e) && e.closest('[role="dialog"]') === null) {
                credit.push(`an About dialog line outside a dialog: ${line.slice(0, 40)}`);
            }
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
                credit.push(`details outside a dialog: ${(text.textContent ?? '').trim().slice(0, 40)}`);
            }
        }

        for (const help of document.querySelectorAll('.rd .helpBtn')) {
            const target = document.getElementById(help.getAttribute('aria-controls') ?? '');
            const open = target !== null && visible(target) && target.getAttribute('role') === 'dialog';
            const expanded = help.getAttribute('aria-expanded');

            if ((expanded === 'true') !== open) {
                credit.push(`help button aria-expanded="${String(expanded)}", dialog open: ${String(open)}`);
            }
        }
    }

    const page = box(document.querySelector('.rd') ?? document.body);
    const addToPlan = controls.filter((c) => {
        const b = box(c);

        return nameOf(c) === 'Add to plan' && b.left >= page.left - 1 && b.right <= page.right + 1;
    }).length;

    return {
        overlap,
        labels,
        rows,
        gaps,
        inset,
        addToPlan,
        startCooks: [...document.querySelectorAll('.rd .startCook')].filter(visible).length,
        hasActions: document.querySelector('.rd .startCook, .rd .quietActs, .rd .quietRow, .rd .btnPair') !== null,
        below,
        credit,
        helpTargets: [...document.querySelectorAll('.rd .helpBtn')].map((b) => b.getAttribute('aria-controls') ?? ''),
        plainAddToPlan: controls.filter((c) => nameOf(c) === 'Add to plan' && !c.classList.contains('planPill')).length,
        device: device !== null,
        topBars: document.querySelectorAll('.rd .topBar').length,
    };
}

/** The About dialogs one board draws: their ids and their text lines. */
export interface AboutDialogs {
    readonly ids: readonly string[];
    readonly lines: readonly string[];
}

/**
 * Reads every dialog a help button on the board opens. Runs in the browser (`page.evaluate`).
 *
 * @returns The ids of those dialogs and the text of each paragraph in them.
 */
export function readAboutDialogs(): AboutDialogs {
    const opened = [...document.querySelectorAll('.rd .helpBtn')]
        .map((b) => document.getElementById(b.getAttribute('aria-controls') ?? ''))
        .filter((d): d is HTMLElement => d !== null && d.getAttribute('role') === 'dialog');

    return {
        ids: opened.map((d) => d.id),
        lines: opened.flatMap((d) =>
            [...d.querySelectorAll('p, li')].map((p) => (p.textContent ?? '').replace(/\s+/g, ' ').trim()),
        ),
    };
}
