/**
 * @module @commise/features-recipes/actions — `SourceStatementSheet` (native): the React Native leaf of
 * `./SourceStatementSheet.tsx`, on the same props, the same view model (`sheetViewOf`) and the same words. A bottom sheet on a
 * phone and a centred dialog from the tablet width, on the design-system `Sheet`. Styled with Tamagui only (ADR-0080).
 *
 * What differs from web, and why:
 * - The effect line is pinned in the footer, above the buttons, so it is read before the confirm at any text size; the body
 *   scrolls and the title and footer stay put.
 * - The two footer actions are the house `DialogActions` in equal shares: side by side from 400 in text units (a phone
 *   stacks at every text size, a tablet dialog stacks once the larger text no longer fits), Publish on top when stacked.
 * - React Native has no `aria-describedby`: a field's error is its accessibility hint (`error`) as well as drawn, and the message
 *   above the field is an assertive live region, so it is spoken as it appears.
 * - The platform back route is the dismiss, and does nothing while the change is in flight.
 *
 * @pattern Adapter over the design-system `Sheet` — the platform expression of the web leaf
 */
import { useMessages } from '@commise/i18n/react';
import { Button } from '@commise/ui/button';
import { DialogActions } from '@commise/ui/dialog-actions';
import { FieldLabel, Input } from '@commise/ui/input';
import { LiveRegion } from '@commise/ui/live-region';
import { RadioList } from '@commise/ui/radio-list';
import { Sheet } from '@commise/ui/sheet';
import { Text } from '@commise/ui/text';
import { useId, type FC } from 'react';
import { styled, YStack } from 'tamagui';

import { editorMessages } from '../editor/messages.js';
import { recipeActionMessages } from './messages.js';
import { sheetViewOf } from './sourceStatementSheetModel.js';
import type { SourceStatementSheetProps } from './sourceStatementSheetProps.js';

const Body = styled(YStack, { name: 'SourceStatementBody', gap: '$4' });
const Field = styled(YStack, { name: 'SourceStatementField', gap: '$1' });
const Footer = styled(YStack, { name: 'SourceStatementFooter', gap: '$3' });

/** The source-statement sheet. */
export const SourceStatementSheet: FC<SourceStatementSheetProps> = ({
    open,
    surface,
    state,
    dispatch,
    recipeConfirmed = false,
    failureText,
    onConfirm,
    onDismiss,
    onDismissed,
}) => {
    const { sourceStatement: m, visibility } = useMessages(recipeActionMessages);
    const { source } = useMessages(editorMessages);
    const view = sheetViewOf({
        surface,
        state,
        messages: m,
        shared: { source, failure: failureText ?? visibility.error },
        recipeConfirmed,
    });
    const fieldId = useId();
    const { field } = view;

    return (
        <Sheet
            open={open}
            // Every close route lands here with `false`; none dismisses while the change is in flight.
            onOpenChange={(next) => {
                if (!next && !view.busy) {
                    onDismiss();
                }
            }}
            title={m.title}
            closeLabel={m.close}
            size="content"
            presentation="dialog"
            busy={view.busy}
            {...(onDismissed === undefined ? {} : { onDismissed })}
            footer={
                <Footer>
                    <Text typeRole="meta" color="$inkMuted">
                        {m.effect}
                    </Text>
                    <DialogActions sideBySideFrom={400} shares="equal">
                        <Button variant="secondary" width="fill" disabled={view.busy} onPress={onDismiss}>
                            {view.dismissLabel}
                        </Button>
                        <Button
                            variant="primary"
                            icon="check"
                            width="fill"
                            busy={view.busy}
                            refused={view.confirmRefused}
                            onPress={onConfirm}
                        >
                            {view.confirmLabel}
                        </Button>
                    </DialogActions>
                </Footer>
            }
        >
            <Body>
                {view.body === undefined ? null : (
                    <Text typeRole="body" color="$ink">
                        {view.body}
                    </Text>
                )}
                <RadioList
                    label={m.title}
                    options={view.options}
                    value={view.value}
                    disabled={view.busy}
                    onChange={(answer) => dispatch({ type: 'choose', answer })}
                />
                {field === undefined ? null : (
                    <Field>
                        <FieldLabel forId={fieldId} label={field.label} />
                        {/* Said above the field: below it, the keyboard and the pinned footer leave it off screen. */}
                        {/* Mounted before there is an error, so the screen reader hears the error appear. */}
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
                            {...(field.kind === 'link' ? { autoCorrect: false } : {})}
                            disabled={view.busy}
                            focusRequested={field.focusRequested}
                            onFocusRequestHandled={() => dispatch({ type: 'focusHandled' })}
                            onChangeText={(text) => dispatch({ type: field.kind, text })}
                            onSubmit={onConfirm}
                        />
                    </Field>
                )}
                {view.errorText === undefined ? null : (
                    <Text role="alert" typeRole="body" color="$dangerText">
                        {view.errorText}
                    </Text>
                )}
            </Body>
        </Sheet>
    );
};
