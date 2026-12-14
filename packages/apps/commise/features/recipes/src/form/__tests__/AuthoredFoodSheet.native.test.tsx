/**
 * Component tests for the native authored-food Sheet (`docs/design/rowEditorOpenDecisions.md` item 1): the
 * create-my-own-food form as a bottom sheet, the web leaf's twin.
 *
 * Every state the form has (§4 "Authoring"): closed, open, a field error, a failed submit, submitting, the duplicate,
 * its reuse in flight and its reuse failed; and the sheet's rules: titled for the food, its close control named, every
 * close route reaching `onCancel`, and `onDismissed` once it is gone. Native has no DOM focus: the Sheet puts the
 * reading cursor on its title, and the duplicate notice takes it as it replaces the form.
 */
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { AccessibilityInfo } from 'react-native';
import { useState, type FC } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dialogTitled } from '@commise/test-utils';
import { role, roleDark } from '@commise/ui/colors';
import { recordedTextInput, recordedTextInputs } from '@commise/ui/testing/record-text-inputs';
import { nativeTokens } from '@commise/ui/native';
import { rgb, rolesFor, systemScheme } from '@commise/ui/testing/system-color-scheme';

import {
    authoredFoodCreateStateOf,
    withAuthoredFoodField,
    type AuthoredFoodCreatePhase,
    type AuthoredFoodCreateState,
} from '../../hooks/authoredFoodCreate.model.js';
import { recipeMessages } from '../../messages.js';
import { AuthoredFoodSheet } from '../AuthoredFoodSheet.native.js';
import { recipeFormMessages } from '../messages.js';
import { render, renderWithTamagui, resolvedColour } from '@commise/ui/testing/tamagui';

// React Native has no `aria-invalid`, and react-native-web drops `accessibilityHint`, so the fields are wrapped to
// record what a screen reader is actually given (`recordedTextInput`).
vi.mock('@commise/ui/text-input', async (importOriginal) => {
    const { recordingTextInputModule } = await import('@commise/ui/testing/record-text-inputs');

    return recordingTextInputModule(await importOriginal<typeof import('@commise/ui/text-input')>());
});

// react-native-web does not implement `sendAccessibilityEvent`; the duplicate case reads the calls.
// The device's scheme is the shared test double, so the paint can be read in both schemes.
vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();
    const { withSystemScheme } = await import('@commise/ui/testing/system-color-scheme');

    return withSystemScheme({
        ...actual,
        AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: vi.fn() },
    });
});

afterEach(() => {
    cleanup();
    recordedTextInputs.clear();
    vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mockClear();
    systemScheme.current = null;
});

const copy = recipeMessages.en.ingredientCreateFood;
const form = recipeFormMessages.en;
const DRAFT = { name: 'saffron', calories: '', proteinG: '', carbsG: '', fatG: '' };
const OPEN: AuthoredFoodCreateState = { kind: 'open', draft: DRAFT, fieldErrors: {}, submitFailed: false };

const handlers = () => ({
    onFieldChange: vi.fn(),
    onSubmit: vi.fn(),
    onReuse: vi.fn(),
    onCancel: vi.fn(),
    onDismissed: vi.fn(),
});

const renderSheet = (state: AuthoredFoodCreateState) => {
    const on = handlers();
    const view = render(<AuthoredFoodSheet state={state} {...on} />);

    return { ...on, ...view };
};

const field = (label: string): HTMLInputElement => screen.getByLabelText<HTMLInputElement>(label);

describe('AuthoredFoodSheet (native) — what a screen reader receives', () => {
    it('hands a field its error as the accessibility hint, and only that field', () => {
        renderSheet({ ...OPEN, fieldErrors: { proteinG: 'out_of_range' } });

        expect(recordedTextInput(copy.proteinLabel).accessibilityHint).toBe(copy.errorOutOfRange);
        expect(recordedTextInput(copy.nameLabel).accessibilityHint).toBeUndefined();
    });

    it('hands a field no aria-invalid, which React Native ignores on device', () => {
        renderSheet({ ...OPEN, fieldErrors: { proteinG: 'out_of_range' } });

        expect(recordedTextInput(copy.proteinLabel)).not.toHaveProperty('aria-invalid');
    });
});

describe('AuthoredFoodSheet (native)', () => {
    it('closed: no sheet, and the same sheet opened is a dialog', () => {
        const on = handlers();
        const { rerender } = render(<AuthoredFoodSheet state={{ kind: 'closed' }} {...on} />);

        expect(screen.queryByRole('dialog')).toBeNull();

        rerender(<AuthoredFoodSheet state={OPEN} {...on} />);

        expect(dialogTitled('Create “saffron”')).toBeTruthy();
    });

    it('open: a sheet titled for the food, its close control named, the typed name in the name field', () => {
        renderSheet(OPEN);

        expect(dialogTitled('Create “saffron”')).toBeTruthy();
        expect(screen.getByRole('button', { name: copy.close })).toBeTruthy();
        expect(field(copy.nameLabel).value).toBe('saffron');

        for (const label of [copy.caloriesLabel, copy.proteinLabel, copy.carbsLabel, copy.fatLabel]) {
            expect(field(label)).toBeTruthy();
        }

        expect(screen.getByText(copy.privateHint)).toBeTruthy();
    });

    it('typing reports each field, and Create submits', () => {
        const { onFieldChange, onSubmit } = renderSheet(OPEN);

        fireEvent.change(field(copy.caloriesLabel), { target: { value: '310' } });
        fireEvent.click(screen.getByRole('button', { name: copy.submit }));

        expect(onFieldChange).toHaveBeenLastCalledWith('calories', '310');
        expect(onSubmit).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['calories', copy.caloriesLabel],
        ['proteinG', copy.proteinLabel],
        ['carbsG', copy.carbsLabel],
        ['fatG', copy.fatLabel],
    ] as const)('typing in the %s field reports that field and no other', (key, label) => {
        const { onFieldChange } = renderSheet(OPEN);

        fireEvent.change(field(label), { target: { value: '7' } });

        expect(onFieldChange).toHaveBeenCalledTimes(1);
        expect(onFieldChange).toHaveBeenCalledWith(key, '7');
    });

    it.each([
        ['calories', copy.caloriesLabel],
        ['proteinG', copy.proteinLabel],
        ['carbsG', copy.carbsLabel],
        ['fatG', copy.fatLabel],
    ] as const)(
        'typing in the %s field clears its own Required and leaves the other fields’ Required showing',
        (key, label) => {
            const REQUIRED = {
                calories: 'required',
                proteinG: 'required',
                carbsG: 'required',
                fatG: 'required',
            } as const;
            const Host: FC = () => {
                const [phase, setPhase] = useState<AuthoredFoodCreatePhase>({ ...OPEN, fieldErrors: REQUIRED });

                return (
                    <AuthoredFoodSheet
                        state={authoredFoodCreateStateOf(phase, { submitting: false, reusePending: false })}
                        {...handlers()}
                        onFieldChange={(field, value) => setPhase((now) => withAuthoredFoodField(now, field, value))}
                    />
                );
            };

            render(<Host />);
            fireEvent.change(field(label), { target: { value: '7' } });

            for (const [other, otherLabel] of [
                ['calories', copy.caloriesLabel],
                ['proteinG', copy.proteinLabel],
                ['carbsG', copy.carbsLabel],
                ['fatG', copy.fatLabel],
            ] as const) {
                expect(recordedTextInput(otherLabel).accessibilityHint).toBe(
                    other === key ? undefined : copy.errorRequired,
                );
            }
        },
    );

    it('a field error is worded under its field', () => {
        renderSheet({ ...OPEN, fieldErrors: { proteinG: 'out_of_range' } });

        expect(screen.getByText(copy.errorOutOfRange)).toBeTruthy();
    });

    it('a failed submit stays in the sheet with the draft, said assertively (statusAuthorFailed)', () => {
        renderSheet({ ...OPEN, draft: { ...DRAFT, calories: '310' }, submitFailed: true });

        expect(screen.getByText(form.statusAuthorFailed)).toBeTruthy();
        expect(field(copy.caloriesLabel).value).toBe('310');
    });

    it('submitting: the fields read only, Create reads busy, and Cancel is unavailable', () => {
        const { onCancel } = renderSheet({ kind: 'submitting', draft: DRAFT });

        expect(field(copy.nameLabel).readOnly).toBe(true);
        expect(screen.getByRole('button', { name: copy.submit }).getAttribute('aria-busy')).toBe('true');

        fireEvent.click(screen.getByRole('button', { name: copy.cancel }));
        expect(onCancel).not.toHaveBeenCalled();
        expect(screen.getByText(copy.submitting)).toBeTruthy();
    });

    it('duplicate: its own sentence takes the reading cursor, and Use that one reuses the food', () => {
        const { onReuse } = renderSheet({
            kind: 'duplicate',
            draft: DRAFT,
            existingFoodId: 'food_mine',
            reusePending: false,
            reuseFailed: false,
        });
        const notice = screen.getByText(copy.duplicateNotice.replace('{name}', 'saffron'));

        expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledWith(notice, 'focus');

        fireEvent.click(screen.getByRole('button', { name: copy.duplicateReuse }));
        expect(onReuse).toHaveBeenCalledTimes(1);
    });

    it('duplicate: a reuse in flight reads busy; a failed reuse is said', () => {
        renderSheet({ kind: 'duplicate', draft: DRAFT, existingFoodId: 'f', reusePending: true, reuseFailed: false });
        expect(screen.getByRole('button', { name: copy.duplicateReuse }).getAttribute('aria-busy')).toBe('true');
        cleanup();

        renderSheet({ kind: 'duplicate', draft: DRAFT, existingFoodId: 'f', reusePending: false, reuseFailed: true });
        expect(screen.getByText(copy.duplicateReuseFailed)).toBeTruthy();
    });

    it.each([
        ['Cancel', () => fireEvent.click(screen.getByRole('button', { name: copy.cancel }))],
        ['Close', () => fireEvent.click(screen.getByRole('button', { name: copy.close }))],
    ])('%s reaches onCancel', (_route, press) => {
        const { onCancel } = renderSheet(OPEN);

        press();

        expect(onCancel).toHaveBeenCalledTimes(1);
    });

    it('reports onDismissed once the sheet is gone, and not before', () => {
        const on = handlers();
        const { rerender } = render(<AuthoredFoodSheet state={OPEN} {...on} />);

        expect(on.onDismissed).not.toHaveBeenCalled();
        rerender(<AuthoredFoodSheet state={{ kind: 'closed' }} {...on} />);

        expect(on.onDismissed).toHaveBeenCalledTimes(1);
    });
});

/**
 * D15: the sheet paints from colour roles at render. A field is the design system's field paint (`fieldPaint`: `ink`
 * on `paper` inside a `lineControl` edge, a `danger` edge when invalid), a field the form has locked while it submits
 * sits on `surfaceMuted`, a label and the hints are `inkMuted`, and an error is `dangerText`.
 */
describe.each(['light', 'dark'] as const)('AuthoredFoodSheet (native) — the %s scheme', (scheme) => {
    const colours = scheme === 'dark' ? roleDark : role;
    const style = (element: Element): CSSStyleDeclaration => getComputedStyle(element);

    it('paints a field ink on paper inside a lineControl edge, its hints in inkMuted', () => {
        systemScheme.current = scheme;
        renderSheet(OPEN);
        const name = field(copy.nameLabel);

        expect(style(name).backgroundColor).toBe(rgb(colours.paper));
        expect(style(name).color).toBe(rgb(colours.ink));
        expect(style(name).borderTopColor).toBe(rgb(colours.lineControl));
        expect(style(screen.getByText(copy.privateHint)).color).toBe(rgb(colours.inkMuted));
        expect(style(screen.getByText(copy.per100gHint)).color).toBe(rgb(colours.inkMuted));
    });

    it('edges an invalid field in danger and says why in dangerText', () => {
        systemScheme.current = scheme;
        renderSheet({ ...OPEN, fieldErrors: { name: 'required' } });

        expect(style(field(copy.nameLabel)).borderTopColor).toBe(rgb(colours.danger));
        expect(style(screen.getByText(copy.errorRequired)).color).toBe(rgb(colours.dangerText));
    });

    it('sits a locked field on surfaceMuted while the food is being saved', () => {
        systemScheme.current = scheme;
        renderSheet({ kind: 'submitting', draft: DRAFT });

        expect(style(field(copy.nameLabel)).backgroundColor).toBe(rgb(colours.surfaceMuted));
    });

    it('says the duplicate in ink', () => {
        systemScheme.current = scheme;
        renderSheet({ kind: 'duplicate', draft: DRAFT, existingFoodId: 'f', reusePending: false, reuseFailed: false });

        expect(style(screen.getByText('You already have a food named “saffron”.')).color).toBe(rgb(colours.ink));
    });
});

/**
 * The "Saving…" line is a typed live region (ADR-0080 §8): the design-system Text in the `meta` role, in `inkMuted`, so
 * it grows with the system text size, size and leading together, to the 2× cap. It is read in both schemes.
 */
describe('AuthoredFoodSheet (native) — the saving line', () => {
    const renderSubmitting = (scheme: 'light' | 'dark', textScale = 1) =>
        renderWithTamagui(
            <AuthoredFoodSheet state={{ kind: 'submitting', draft: DRAFT }} {...handlers()} />,
            scheme,
            textScale,
        );

    it('says it politely, in the meta role, grown with the system text size to the 2× cap', () => {
        const spec = nativeTokens.type.meta;
        renderSubmitting('light', 3.1);
        const line = screen.getByText(copy.submitting);
        const style = getComputedStyle(line);

        expect(line.getAttribute('aria-live')).toBe('polite');
        expect(style.fontFamily).toContain(spec.fontFamily);
        expect(style.fontSize).toBe(`${String(spec.fontSize * 2)}px`);
        expect(style.lineHeight).toBe(`${String(spec.lineHeight * 2)}px`);
    });

    it.each(['light', 'dark'] as const)('paints it in inkMuted in the %s scheme', (scheme) => {
        renderSubmitting(scheme);

        expect(resolvedColour(screen.getByText(copy.submitting), 'color')).toBe(rgb(rolesFor(scheme).inkMuted));
    });
});
