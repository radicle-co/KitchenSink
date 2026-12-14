/**
 * The device proof that a refused Done shows its reason (003A U12-C1): a pure reader of one Maestro hierarchy dump.
 * `assertVisible` is not the proof, because iOS counts an element under the keyboard or the pinned footer as visible.
 * The proof reads each element's BOUNDS instead, by its testID, never by its text: the iOS keyboard's return key can
 * also read "Done".
 *
 * One dump gives one verdict line. It is `BOUNDS FAIL` when
 * - the note, the footer, the sheet's title row or the Amount column is missing from the dump;
 * - the note's bottom edge is below the footer's top edge (the footer covers it);
 * - the note's top edge or the Amount label's top edge is above the title row's bottom edge (the header covers it);
 * - a keyboard is up.
 *
 * Two signals say a keyboard is up, and either one counts. (1) A keyboard
 * element in the dump: an input-method node (Android's IME is in the app's hierarchy), or an iOS keyboard key. (2) With
 * a keyboard-down BASELINE dump of the same sheet: the footer's bottom edge sits more than a tenth of the screen's
 * height above where it sat in the baseline, because the sheet lifts above the keyboard.
 *
 * Pure: it reads two parsed dumps and answers one verdict.
 *
 * @pattern Specification — `judgeBounds` is one rule over the measured edges, with the reasons it failed
 */

/** A box in the dump's own unit (points on iOS, pixels on Android). */
export interface Box {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
}

/** One node of a Maestro hierarchy dump: only what is read here. */
export interface DumpNode {
    readonly attributes?: Readonly<Record<string, string | undefined>>;
    readonly children?: readonly DumpNode[];
}

/** The test ids the proof reads, set in the editor's native leaf, its sheet and the design system's sheet panel. */
export const PROOF_IDS = {
    note: 'ingredientAmountNote',
    footer: 'ingredientSheetFooter',
    header: 'sheetTitleRow',
    label: 'ingredientAmountColumn',
} as const;

/** The share of the screen's height the footer must have risen by for the baseline signal to say "keyboard". */
export const KEYBOARD_LIFT_SHARE = 0.1;

const BOUNDS = /^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/;

/**
 * A dump's `bounds` text, `[left,top][right,bottom]`.
 *
 * @param text - The attribute.
 * @returns The box, or `undefined` for text that is not one.
 */
export function parseBounds(text: string | undefined): Box | undefined {
    const match = text === undefined ? null : BOUNDS.exec(text);

    return match === null
        ? undefined
        : { left: Number(match[1]), top: Number(match[2]), right: Number(match[3]), bottom: Number(match[4]) };
}

/** Every node of the dump, parent first. */
function* nodesOf(root: DumpNode): Generator<DumpNode> {
    yield root;

    for (const child of root.children ?? []) {
        yield* nodesOf(child);
    }
}

/** The box of the first node whose `resource-id` is exactly `id`. */
function boxById(root: DumpNode, id: string): Box | undefined {
    for (const node of nodesOf(root)) {
        if (node.attributes?.['resource-id'] === id) {
            return parseBounds(node.attributes['bounds']);
        }
    }

    return undefined;
}

/** What the platform's keyboard node looks like in a dump: Android's input-method package, or iOS's keyboard views. */
const KEYBOARD_NODE = /inputmethod|^UIKeyboard|^inputView$/;

/**
 * The first keyboard element in the dump.
 *
 * @param root - The dump.
 * @returns What it is called, or `undefined` when the dump holds none.
 */
export function keyboardElementIn(root: DumpNode): string | undefined {
    for (const node of nodesOf(root)) {
        const id = node.attributes?.['resource-id'];
        const box = parseBounds(node.attributes?.['bounds']);

        if (id !== undefined && KEYBOARD_NODE.test(id) && box !== undefined && box.bottom > box.top) {
            return id;
        }
    }

    return undefined;
}

/** What the reader found in one dump. */
export interface SheetReading {
    readonly platform: string;
    readonly screenHeight: number;
    readonly note: Box | undefined;
    readonly footer: Box | undefined;
    readonly header: Box | undefined;
    readonly label: Box | undefined;
    /** How a keyboard showed, or `absent`. */
    readonly keyboard: string;
}

/** How the keyboard showed: its own element wins, then the footer's lift, else `absent`. */
function keyboardAnswer(element: string | undefined, lifted: boolean): string {
    if (element !== undefined) {
        return `present:${element}`;
    }

    return lifted ? 'present:footer-lifted' : 'absent';
}

/**
 * Read one dump, with a keyboard-down baseline of the same sheet when there is one.
 *
 * @param dump - The dump to judge.
 * @param platform - `ios` or `android`, printed in the verdict.
 * @param baseline - A dump of the open sheet before any field had focus.
 * @returns The boxes and the keyboard answer.
 */
export function readSheet(dump: DumpNode, platform: string, baseline?: DumpNode): SheetReading {
    const footer = boxById(dump, PROOF_IDS.footer);
    const baselineFooter = baseline === undefined ? undefined : boxById(baseline, PROOF_IDS.footer);
    const screen = parseBounds(dump.attributes?.['bounds']);
    // The root of an iOS dump is the app window; an Android dump's root has none, so the widest bottom edge stands in.
    const screenHeight =
        screen?.bottom ??
        Math.max(...[...nodesOf(dump)].map((node) => parseBounds(node.attributes?.['bounds'])?.bottom ?? 0));
    const element = keyboardElementIn(dump);
    const lifted =
        footer !== undefined &&
        baselineFooter !== undefined &&
        baselineFooter.bottom - footer.bottom > KEYBOARD_LIFT_SHARE * screenHeight;

    return {
        platform,
        screenHeight,
        note: boxById(dump, PROOF_IDS.note),
        footer,
        header: boxById(dump, PROOF_IDS.header),
        label: boxById(dump, PROOF_IDS.label),
        keyboard: keyboardAnswer(element, lifted),
    };
}

/** The verdict on one reading. */
export interface Verdict {
    readonly ok: boolean;
    readonly reasons: readonly string[];
}

/**
 * Judge a reading. Pure.
 *
 * @param reading - What `readSheet` found.
 * @returns Whether every bound holds, and every reason one does not.
 */
export function judgeBounds(reading: SheetReading): Verdict {
    const { note, footer, header, label } = reading;
    const reasons: string[] = [];

    for (const [name, box] of [
        ['note', note],
        ['footer', footer],
        ['header', header],
        ['label', label],
    ] as const) {
        if (box === undefined) {
            reasons.push(`${name} is missing from the dump`);
        }
    }

    if (note !== undefined && footer !== undefined && note.bottom > footer.top) {
        reasons.push(
            `the footer covers the note (note bottom ${String(note.bottom)} > footer top ${String(footer.top)})`,
        );
    }

    if (note !== undefined && header !== undefined && note.top < header.bottom) {
        reasons.push(
            `the header covers the note (note top ${String(note.top)} < header bottom ${String(header.bottom)})`,
        );
    }

    if (label !== undefined && header !== undefined && label.top < header.bottom) {
        reasons.push(
            `the header covers the Amount label (label top ${String(label.top)} < header bottom ${String(header.bottom)})`,
        );
    }

    if (reading.keyboard !== 'absent') {
        reasons.push(`a keyboard is up (${reading.keyboard})`);
    }

    return { ok: reasons.length === 0, reasons };
}

const show = (box: Box | undefined): string =>
    box === undefined
        ? 'missing'
        : `[${String(box.left)},${String(box.top)}][${String(box.right)},${String(box.bottom)}]`;

/**
 * The one line a dump gets: `BOUNDS OK|FAIL platform=… note=… footer=… header=… label=… keyboard=…`, and each reason.
 *
 * @param reading - What `readSheet` found.
 * @param verdict - What `judgeBounds` said of it.
 * @returns The line.
 */
export function boundsLine(reading: SheetReading, verdict: Verdict): string {
    const head = `BOUNDS ${verdict.ok ? 'OK' : 'FAIL'} platform=${reading.platform} note=${show(reading.note)} footer=${show(reading.footer)} header=${show(reading.header)} label=${show(reading.label)} keyboard=${reading.keyboard}`;

    return verdict.reasons.length === 0 ? head : `${head} :: ${verdict.reasons.join('; ')}`;
}
