/**
 * @module @commise/features-recipes/form — `SourceInputRow` (native): the Source field itself (ADR-0089), the React Native
 * leaf of `./SourceInputRow.tsx`, on the same props. Styled with Tamagui only (ADR-0080). React Native has no
 * `aria-describedby`, so the field is given its hint, status and error as its accessibility hint, and each is also drawn.
 */
import { useMessages } from '@commise/i18n/react';
import { FieldLabel, Input } from '@commise/ui/input';
import { Text } from '@commise/ui/text';
import { SOURCE_LINK_INPUT_MAX_LENGTH } from '@kitchensink/recipe-core';
import type { FC } from 'react';

import { editorMessages } from '../editor/messages.js';
import { sourceErrorId, sourceNoteId, sourceWarningId } from './fieldErrorIds.js';
import { sourceFieldId } from './fieldIds.js';
import { SourceColumn } from './SourceColumn.native.js';
import { SourceStartButton } from './SourceStartButton.native.js';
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
    const hint = [status, pastedNote, warning].filter((part) => part !== undefined).join(' ');

    return (
        <SourceColumn>
            <FieldLabel forId={sourceFieldId} label={m.label} hint={status} />
            <Input
                id={sourceFieldId}
                value={view.text}
                label={m.label}
                hint={hint}
                inputMode="url"
                maxLength={SOURCE_LINK_INPUT_MAX_LENGTH}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="off"
                {...(error === undefined ? {} : { error })}
                onChangeText={onChange}
                onSubmit={onTouched}
            />
            {pastedNote === undefined ? null : (
                <Text nativeID={sourceNoteId} typeRole="meta" color="$inkMuted">
                    {pastedNote}
                </Text>
            )}
            {warning === undefined ? null : (
                <Text nativeID={sourceWarningId} typeRole="meta" color="$inkMuted">
                    {warning}
                </Text>
            )}
            {error === undefined ? null : (
                <Text nativeID={sourceErrorId} accessibilityRole="alert" typeRole="meta" color="$dangerText">
                    {error}
                </Text>
            )}
            {removeLabel === undefined ? null : <SourceStartButton label={removeLabel} onPress={onRemove} />}
            <SourceStartButton label={m.sayWhere} onPress={onSayWhere} />
        </SourceColumn>
    );
};
