/**
 * @module @commise/features-recipes/actions — `StatementAnswerField` (native): the field an answer reveals in the statement
 * sheet (ADR-0095). React Native has no `aria-describedby`, so the error is the field's accessibility hint and is also said
 * above the field as an assertive live region, where the keyboard cannot hide it.
 */
import { FieldLabel, Input } from '@commise/ui/input';
import { LiveRegion } from '@commise/ui/live-region';
import { useId, type FC } from 'react';
import { styled, YStack } from 'tamagui';

import type { StatementAnswerFieldProps } from './statementAnswerFieldProps.js';

const Field = styled(YStack, { name: 'SourceStatementField', gap: '$1' });

/**
 * The field an answer reveals.
 *
 * @componentKind render
 */
export const StatementAnswerField: FC<StatementAnswerFieldProps> = ({ field, busy, dispatch, onConfirm }) => {
    const fieldId = useId();

    return (
        <Field>
            <FieldLabel forId={fieldId} label={field.label} />
            {/* Said above the field (below it the keyboard and the pinned footer hide it), and mounted before there is an error so it is heard appearing. */}
            <LiveRegion politeness="assertive" typeRole="caption" tone="dangerText">
                {field.error ?? ''}
            </LiveRegion>
            <Input
                id={fieldId}
                label={field.label}
                value={field.value}
                invalid={field.error !== undefined}
                {...(field.error === undefined ? {} : { error: field.error })}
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
        </Field>
    );
};
