/**
 * @module @commise/features-recipes/actions — `StatementAnswerField` (web): the field an answer reveals in the statement
 * sheet (ADR-0095): a label, the input, and its error tied to it. The native leaf is `./StatementAnswerField.native.tsx`.
 */
import { FieldLabel, fieldErrorId, Input } from '@commise/ui/input';
import { useId, type FC } from 'react';

import type { StatementAnswerFieldProps } from './statementAnswerFieldProps.js';

/**
 * The field an answer reveals.
 *
 * @componentKind render
 */
export const StatementAnswerField: FC<StatementAnswerFieldProps> = ({ field, busy, dispatch, onConfirm }) => {
    const fieldId = useId();

    return (
        <div className="flex flex-col gap-1">
            <FieldLabel forId={fieldId} label={field.label} />
            <Input
                id={fieldId}
                value={field.value}
                invalid={field.error !== undefined}
                {...(field.error === undefined ? {} : { describedBy: fieldErrorId(fieldId) })}
                inputMode={field.inputMode}
                {...(field.maxLength === undefined ? {} : { maxLength: field.maxLength })}
                autoCapitalize={field.autoCapitalize}
                {...(field.autoCorrect === undefined ? {} : { autoCorrect: field.autoCorrect })}
                disabled={busy}
                focusRequested={field.focusRequested}
                onFocusRequestHandled={() => {
                    dispatch({ type: 'focusHandled' });
                }}
                onChangeText={(text) => {
                    dispatch({ type: field.kind, text });
                }}
                onSubmit={onConfirm}
            />
            {field.error === undefined ? null : (
                <p id={fieldErrorId(fieldId)} className="text-caption text-danger-text">
                    {field.error}
                </p>
            )}
        </div>
    );
};
