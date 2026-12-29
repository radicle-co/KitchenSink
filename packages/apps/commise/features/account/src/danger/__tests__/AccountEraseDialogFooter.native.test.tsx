/**
 * The erase dialog's footer and its two answer lines (`docs/design/compactHeightLayout.md` §9.2; designer's must-fix of
 * 2026-12-27, targets 3 and 4). Sideways with the keyboard up, the pinned footer took the whole card and hid the phrase
 * field, so on a card too low to hold the field and the buttons the footer is the last item of the scroller. An error
 * would make that footer taller, so the busy line and the error line sit at the END OF THE CONTENT, under the phrase
 * field, and the footer holds only the two buttons and never changes height.
 *
 * - The error line asks the reveal host to show it once, at its first layout report, and only after a press in THIS
 *   opening was refused: a dialog that opens with an old error stays at its title (designer's condition).
 * - A footer that moves around the line sends no second request and leaves the same alert node (F9).
 * - The scroller still hands taps through while the keyboard is up (F11).
 *
 * jsdom has no layout, so the boxes are given heights (`@commise/ui/testing/layout-report`). The reveal host is real; a
 * spy revealer inside its scroller records the requests the line sends.
 */
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { ComponentType, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FieldRevealer } from '@commise/ui/field-reveal';
import { boxStub, reportHeightOf, type DialogBoxHeights } from '@commise/ui/testing/layout-report';
import { render } from '@commise/ui/testing/tamagui';

const spy = vi.hoisted(() => ({ release: vi.fn<() => void>(), revealer: vi.fn<FieldRevealer>() }));

vi.mock('tamagui', async (importOriginal) => {
    const { withMarkedScrollView } = await import('@commise/ui/testing/marked-scroll-view');

    return withMarkedScrollView(
        await importOriginal<{ ScrollView: ComponentType<{ keyboardShouldPersistTaps?: string }> }>(),
    );
});
vi.mock('@commise/ui/dialog-frame', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@commise/ui/dialog-frame')>();
    const { FieldRevealContext } = await import('@commise/ui/field-reveal');

    return {
        ...actual,
        // The real scroller and host, and a spy revealer in the content and the footer inside it.
        DialogBody: ({ children }: { readonly children: ReactNode }) => (
            <actual.DialogBody>
                <FieldRevealContext.Provider value={spy.revealer}>{children}</FieldRevealContext.Provider>
            </actual.DialogBody>
        ),
    };
});

import { makeCancel, makeConfirm, makeFailure } from '../__fixtures__/index.js';
import { AccountEraseDialog } from '../AccountEraseDialog.native.js';
import type { AccountEraseDialogProps } from '../model.js';

const PHRASE = 'ERASE MY DATA';
const ERROR = 'We couldn’t start erasing your data. Try again.';
const boxes = boxStub();

beforeEach(() => {
    spy.revealer.mockImplementation(() => spy.release);
    boxes.install();
});

afterEach(() => {
    cleanup();
    boxes.restore();
    vi.restoreAllMocks();
    spy.revealer.mockReset();
    spy.release.mockReset();
});

const baseProps = (overrides: Partial<AccountEraseDialogProps> = {}): AccountEraseDialogProps => ({
    open: true,
    children: null,
    confirm: makeConfirm({ disabled: false }),
    cancel: makeCancel(),
    alert: { line: '', occurrence: 0 },
    announcement: '',
    phrase: PHRASE,
    onPhraseChange: vi.fn(),
    ...overrides,
});

/** The two buttons of the dialog under test, at rest again after a press. Set by {@link show}. */
let settled: () => Partial<AccountEraseDialogProps>;

/**
 * Render the dialog and hand back a way to change its props, as its caller does while an erase runs. A press on Erase
 * makes the caller busy inside the press event. The real caller is busy a task later (TanStack Query tells React about
 * `pending` then), so this is the shortest path to the same states and it shows no render with the press, the old error
 * and no busy state. The real flow mounts the dialog fresh for each opening, so an old error with `asked` false
 * cannot occur there today.
 */
function show(overrides: Partial<AccountEraseDialogProps> = {}): (next: Partial<AccountEraseDialogProps>) => void {
    const buttons = (busy: boolean): Partial<AccountEraseDialogProps> => ({
        confirm: makeConfirm({ disabled: false, busy, onPress: () => change(buttons(true)) }),
        cancel: makeCancel({ disabled: busy }),
    });
    settled = () => buttons(false);
    let current: Partial<AccountEraseDialogProps> = { ...buttons(false), ...overrides };
    const { rerender } = render(<AccountEraseDialog {...baseProps(current)} />);

    const change = (next: Partial<AccountEraseDialogProps>): void => {
        // The waiting line and the failure are the caller's to state on each change.
        const kept = { ...current };
        delete kept.waitLine;
        delete kept.errorLine;
        delete kept.alert;
        current = { ...kept, ...next };
        rerender(<AccountEraseDialog {...baseProps(current)} />);
    };

    return change;
}

/** What the alert regions say; an empty region says nothing. */
const said = (): string[] =>
    screen
        .queryAllByRole('alert')
        .map((region) => region.textContent ?? '')
        .filter((text) => text !== '');

/** The failure line that is seen, as against the hidden region that speaks it. */
const seenLine = (): HTMLElement | undefined =>
    screen.queryAllByText(ERROR).find((node) => node.closest('[role="alert"]') === null);

const erase = (): HTMLElement => screen.getByRole('button', { name: 'Erase my data' });
const cancel = (): HTMLElement => screen.getByRole('button', { name: 'Cancel' });
const alertLine = (): HTMLElement => {
    const line = seenLine();

    if (line === undefined) {
        throw new Error('no failure line');
    }

    return line;
};
const footerBox = (): HTMLElement => screen.getByTestId('dialogFooter');
const nearestRequests = (): number => spy.revealer.mock.calls.filter(([request]) => request.kind === 'nearest').length;

/** Report the boxes' heights from the nodes on screen, as a layout pass does. */
function layOut(heights: DialogBoxHeights): void {
    boxes.set(heights);
    const heading = screen.getByRole('heading', { name: 'Erase my data' });

    act(() => {
        reportHeightOf(heading.closest('[role="dialog"]') as HTMLElement, heights.card);
    });
    act(() => {
        reportHeightOf(heading.parentElement as HTMLElement, heights.content);
    });
    act(() => {
        reportHeightOf(footerBox(), heights.footer);
    });
}

/** The box around a node reports its layout, as a layout pass does once the content is on screen. */
function reportAround(node: HTMLElement): void {
    act(() => {
        reportHeightOf(node.parentElement as HTMLElement, 40);
    });
}

/** The refused erase's line reports its layout. */
const reportErrorLine = (): void => {
    reportAround(alertLine());
};

describe('the erase dialog’s answer lines sit at the end of the content', () => {
    it('draws the busy line under the phrase field, in the scroller, and not in the footer', () => {
        show({ confirm: makeConfirm({ disabled: false, busy: true }), cancel: makeCancel({ disabled: true }) });

        const field = screen.getByLabelText('Confirmation phrase');
        const line = screen.getByText('Erasing…');

        expect(field.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
            Node.DOCUMENT_POSITION_FOLLOWING,
        );
        expect(line.closest('[data-scroll-region]')).not.toBeNull();
    });

    it('draws the error under the phrase field, in the scroller, spoken as an alert, and not in the footer', () => {
        show(makeFailure(ERROR));

        const field = screen.getByLabelText('Confirmation phrase');

        expect(said()).toEqual([ERROR]);
        expect(field.compareDocumentPosition(alertLine()) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
            Node.DOCUMENT_POSITION_FOLLOWING,
        );
        expect(alertLine().closest('[data-scroll-region]')).not.toBeNull();
    });

    it('F9: the footer holds the two buttons and nothing else, with or without an error', () => {
        show(makeFailure(ERROR));

        expect(within(footerBox()).queryByText(ERROR)).toBeNull();
        expect(within(footerBox()).getByRole('button', { name: 'Cancel' })).toBeTruthy();
        expect(within(footerBox()).getByRole('button', { name: 'Erase my data' })).toBeTruthy();
    });
});

describe('the error line shows itself only after a press in this opening was refused', () => {
    it('stays at the title when the dialog opens with an error already there', () => {
        show(makeFailure(ERROR));
        reportErrorLine();

        expect(nearestRequests()).toBe(0);
    });

    it('asks once when a press is refused: busy while it runs, the error when it fails', () => {
        const change = show();

        fireEvent.click(erase());
        reportAround(screen.getByText('Erasing…'));

        expect(nearestRequests()).toBe(0);

        change({ ...settled(), ...makeFailure(ERROR) });

        expect(nearestRequests()).toBe(0);

        reportErrorLine();

        expect(nearestRequests()).toBe(1);
        const field = spy.revealer.mock.calls.find(([request]) => request.kind === 'nearest')?.[0].field;

        expect(field instanceof HTMLElement && field.contains(alertLine())).toBe(true);
    });

    it('L1: asks nothing while the refused erase’s line is mounted and has not reported its layout', () => {
        const change = show();

        fireEvent.click(erase());
        change({ ...settled(), ...makeFailure(ERROR) });

        expect(alertLine()).toBeTruthy();
        expect(nearestRequests()).toBe(0);
    });

    it('retrying from an old error asks once, after the second refusal is shown', () => {
        const change = show(makeFailure(ERROR));

        fireEvent.click(erase());
        reportAround(screen.getByText('Erasing…'));

        expect(nearestRequests()).toBe(0);

        change({ ...settled(), ...makeFailure(ERROR) });
        reportErrorLine();

        expect(nearestRequests()).toBe(1);
    });

    it('asks nothing when the dialog is closed and opened again with the error', () => {
        const change = show();

        fireEvent.click(erase());
        change({ ...settled(), ...makeFailure(ERROR) });
        reportErrorLine();
        change({ open: false });
        change({ open: true, ...makeFailure(ERROR) });
        reportErrorLine();

        expect(nearestRequests()).toBe(1);
    });
});

describe('a footer that moves around the error line', () => {
    it('F9: sends no second request and leaves the same alert node', () => {
        const change = show();

        fireEvent.click(erase());
        change({ ...settled(), ...makeFailure(ERROR) });
        reportErrorLine();
        const line = alertLine();

        layOut({ card: 126, content: 300, footer: 152 });

        expect(erase().closest('[data-scroll-region]')).not.toBeNull();
        expect(alertLine()).toBe(line);
        expect(nearestRequests()).toBe(1);
    });

    it('F11: the scroller still hands taps through while the keyboard is up, with Erase inside it', () => {
        show();
        layOut({ card: 126, content: 300, footer: 152 });

        const region = erase().closest('[data-scroll-region]');

        expect(region?.getAttribute('data-scroll-region')).toBe('handled');
        expect(cancel().closest('[data-scroll-region]')).toBe(region);
    });
});

/**
 * The waiting line stands in the footer, above the buttons, and the words are spoken by one region in the content: the
 * footer mounts again when it moves into the scroller, and Android does not speak a region that mounts with its text.
 */
describe('the erase dialog’s waiting line', () => {
    const WAIT = 'You can erase your data once your recipes have loaded.';
    const READY = 'Your recipes have loaded. You can erase your data now.';

    const spoken = (): HTMLElement => {
        const region = document.body.querySelector<HTMLElement>('[aria-live="polite"]');

        if (region === null) {
            throw new Error('no spoken region');
        }

        return region;
    };

    it('stands in the footer, before the buttons, only while the confirm action waits', () => {
        const change = show({ waitLine: WAIT, confirm: makeConfirm() });
        const line = within(footerBox()).getByText(WAIT);

        expect(line.compareDocumentPosition(cancel()) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
            Node.DOCUMENT_POSITION_FOLLOWING,
        );

        change({ announcement: READY });

        expect(within(footerBox()).queryByText(WAIT)).toBeNull();
    });

    it('is spoken by the same node before and after the footer moves, and the phrase field keeps its node', () => {
        const change = show();
        const region = spoken();
        const field = screen.getByLabelText('Confirmation phrase');

        change({ waitLine: WAIT, confirm: makeConfirm() });
        layOut({ card: 126, content: 300, footer: 152 });

        expect(erase().closest('[data-scroll-region]')).not.toBeNull();
        expect(spoken()).toBe(region);
        expect(region.textContent).toBe(WAIT);
        expect(footerBox().contains(region)).toBe(false);

        change({ announcement: READY });
        layOut({ card: 600, content: 300, footer: 100 });

        expect(erase().closest('[data-scroll-region]')).toBeNull();
        expect(spoken()).toBe(region);
        expect(region.textContent).toBe(READY);
        expect(screen.getByLabelText('Confirmation phrase')).toBe(field);
    });
});
