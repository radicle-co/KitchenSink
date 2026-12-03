/**
 * @module @commise/ui/testing/footer-fit-types — the shape of one footer button for `footerFit.ts`, in a module of its
 * own so a test table can name it without pulling in the font reader (which needs Node's types).
 */

/** One footer button: its label and whether it draws a glyph beside it. */
export interface FooterAction {
    readonly label: string;
    readonly glyph: boolean;
}
