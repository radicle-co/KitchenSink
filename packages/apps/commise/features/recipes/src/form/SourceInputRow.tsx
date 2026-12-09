/**
 * @module @commise/features-recipes/form — `SourceInputRow` (web): the Source field itself (ADR-0089). A single-line URL
 * field under its label, with the hint or the site under it, the paste's note, the warning and the error, all named by the
 * field's `aria-describedby`, and a "Remove source" text button once there is text. The native leaf is
 * `./SourceInputRow.native.tsx`.
 */
import { useMessages } from '@commise/i18n/react';
import { Button } from '@commise/ui/button';
import { FieldLabel, Input, fieldHintId } from '@commise/ui/input';
import { SOURCE_LINK_INPUT_MAX_LENGTH } from '@kitchensink/recipe-core';
import type { FC } from 'react';

import { editorMessages } from '../editor/messages.js';
import { sourceErrorId, sourceNoteId, sourceWarningId } from './fieldErrorIds.js';
import { describedByOf, sourceFieldId } from './fieldIds.js';
import type { SourceInputView } from './sourceFieldView.js';

/** Props for `SourceInputRow`. */
export interface SourceInputRowProps {
    readonly view: SourceInputView;
    /** The cook typed in the field. */
    readonly onChange: (text: string) => void;
    /** The cook left the field, or pressed its Done key. */
    readonly onTouched: () => void;
    /** "Remove source". */
    readonly onRemove: () => void;
    /** The cook asked to say where the recipe is from. */
    readonly onSayWhere: () => void;
}

/**
 * The field: empty, filled, unusable or a Commise link.
 *
 * @componentKind render
 */
export const SourceInputRow: FC<SourceInputRowProps> = ({ view, onChange, onTouched, onRemove, onSayWhere }) => {
    const { source: m } = useMessages(editorMessages);
    const { status, warning, error, pastedNote, removeLabel } = view;

    return (
        // Leaving the field is the cook being done typing: the blur bubbles to here, so the leaf needs no ref.
        <div className="flex flex-col gap-1" onBlur={onTouched}>
            <FieldLabel forId={sourceFieldId} label={m.label} hint={status} />
            <Input
                id={sourceFieldId}
                value={view.text}
                inputMode="url"
                maxLength={SOURCE_LINK_INPUT_MAX_LENGTH}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="off"
                invalid={error !== undefined}
                describedBy={describedByOf(
                    fieldHintId(sourceFieldId),
                    pastedNote === undefined ? undefined : sourceNoteId,
                    warning === undefined ? undefined : sourceWarningId,
                    error === undefined ? undefined : sourceErrorId,
                )}
                onChangeText={onChange}
                onSubmit={onTouched}
            />
            {pastedNote === undefined ? null : (
                <p id={sourceNoteId} className="text-caption text-ink-muted">
                    {pastedNote}
                </p>
            )}
            {warning === undefined ? null : (
                <p id={sourceWarningId} className="text-caption text-ink-muted">
                    {warning}
                </p>
            )}
            {error === undefined ? null : (
                <p id={sourceErrorId} className="text-caption text-danger-text">
                    {error}
                </p>
            )}
            {removeLabel === undefined ? null : (
                <div>
                    <Button variant="ghost" onPress={onRemove}>
                        {removeLabel}
                    </Button>
                </div>
            )}
            <div>
                <Button variant="ghost" onPress={onSayWhere}>
                    {m.sayWhere}
                </Button>
            </div>
        </div>
    );
};
