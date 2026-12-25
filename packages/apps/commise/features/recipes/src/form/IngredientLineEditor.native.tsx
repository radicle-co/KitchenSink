/**
 * @module @commise/features-recipes/form — `IngredientLineEditor` (native): the row editor's fields (build spec §7.5.2),
 * drawn inside either frame, the phone sheet or the tablet's inline panel. The React Native leaf of
 * `./IngredientLineEditor.tsx`: "Counted as" and the food with Change, the cook's own words and the note, Amount (with
 * "+ Add a range"), Unit and Preparation, then Food details. Amount and Unit share line 1 with the amount note under
 * them, as one group. Preparation sits beside the group where there is room and wraps below it in the phone sheet.
 *
 * `props → JSX` over the row editor's view (`RowLineEditorView`); every edit is the view's.
 *
 * @pattern Template — one field layout, framed by `IngredientLineEditorSheet` and the row's inline panel
 * @pattern Adapter over the screen-reader focus API — the review notice holds the ref the jump's focus request moves
 *     the cursor to
 */
import { Button } from '@commise/ui/button';
import { Combobox } from '@commise/ui/combobox';
import { useFocusRequest } from '@commise/ui/focus-request';
import { FieldLabel, Input } from '@commise/ui/input';
import { PressScale } from '@commise/ui/press-scale';
import { moveScreenReaderFocus } from '@commise/ui/screen-reader-focus';
import { StatusBadge } from '@commise/ui/status-badge';
import { Text as DesignText } from '@commise/ui/text';
import { useRef, type FC } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { XStack, YStack } from 'tamagui';

import { ingredientUnitNoteId } from './fieldErrorIds.js';
import type { IngredientLineEditorProps } from './IngredientLineEditor.js';
import type { RecipeFormMessages } from './messages.js';
import type { RowLineEditorView } from './ingredientRowView.js';

/**
 * One bound of the amount: empty means no amount, never "0" (R40). Its text is the view's (`amountLow`/`amountHigh`),
 * which keeps what the cook typed, so "1." is not rewritten to "1" on the way to "1.5".
 *
 * PLATFORM-FORK: native has no `aria-describedby` or `aria-invalid`, so the amount note is the field's accessibility
 * hint (the design-system `Input`'s `error`, which also draws the danger edge). The field holds itself in view while
 * the cook types in it.
 */
const AmountField: FC<{
    readonly id: string;
    readonly value: string;
    readonly invalid: boolean;
    readonly note: string | undefined;
    readonly onChange: (text: string) => void;
    readonly onBlur: () => void;
    readonly focus: RowLineEditorView['amountFocus'];
    readonly accessibleName: string;
}> = ({ id, value, invalid, note, onChange, onBlur, focus, accessibleName }) => (
    <YStack width={64}>
        <Input
            id={id}
            label={accessibleName}
            inputMode="decimal"
            value={value}
            onChangeText={onChange}
            onBlur={onBlur}
            focusRequested={focus.requested}
            onFocusRequestHandled={focus.onHandled}
            invalid={invalid}
            {...(note === undefined ? {} : { error: note })}
        />
    </YStack>
);

/**
 * The notice that heads the editor of a line under review: what is wrong, then the cook's own words. The jump to a line
 * under review raises `noticeFocus`, and the notice answers it by moving the SCREEN-READER cursor onto itself (never the
 * keyboard), so a cook hears what is wrong first and no text field takes the keyboard, as on the web.
 *
 * It is ONE accessible element, so VoiceOver and TalkBack read the badge, the reason and the cook's words as one unit.
 * It carries no label of its own: its badge says "Needs review" inside it, and a View a heading or label inside already
 * names takes no name (`docs/design/nativeContainerNames.md` N1.2). The web group keeps its name (N1.7).
 *
 * @pattern Adapter over the screen-reader focus API, through the house focus request
 */
const ReviewNotice: FC<{
    readonly notice: NonNullable<RowLineEditorView['reviewNotice']>;
    readonly focus: RowLineEditorView['noticeFocus'];
    readonly m: RecipeFormMessages;
}> = ({ notice, focus, m }) => {
    // The notice's node: moving the screen-reader cursor onto it has no declarative form.
    const node = useRef<View>(null);

    useFocusRequest(focus?.requested === true, () => moveScreenReaderFocus(node.current), focus?.onHandled);

    return (
        // The notice heads the editor: what is wrong, then the cook's own words.
        <View ref={node} accessible>
            <YStack gap="$1">
                <YStack alignSelf="flex-start">
                    <StatusBadge status="attention">{m.statusNeedsReview}</StatusBadge>
                </YStack>
                <DesignText typeRole="caption" color="$inkMuted">
                    {m.statusExplainNeedsReview}
                </DesignText>
                {notice.originalLine !== undefined && (
                    <>
                        <DesignText typeRole="caption" color="$inkMuted">
                            {m.rowYouWroteLabel}
                        </DesignText>
                        <DesignText typeRole="body" color="$ink" selectable>
                            {notice.originalLine}
                        </DesignText>
                    </>
                )}
            </YStack>
        </View>
    );
};

/** The width from which "Name on the recipe" and "Note" share a row (a tablet). */
const TABLET_WIDTH = 600;

/**
 * The row editor's fields.
 *
 * @componentKind render
 */
export const IngredientLineEditor: FC<IngredientLineEditorProps> = ({ view, index, m, details }) => {
    // On a phone Name and Note stack full width: side by side the name box showed a few letters at the largest text size
    // and its label wrapped. Each is its own field, so a tablet keeps them in one row.
    const stacked = useWindowDimensions().width < TABLET_WIDTH;
    const pairedField = stacked ? { alignSelf: 'stretch' } : { minWidth: 160, flexGrow: 1, flexBasis: 160 };

    // A refused amount that was not mistyped here (the form's refusal) has no note of its own, but an invalid field
    // still has to say why to a screen reader: the sentence the row shows for it.
    const amountHint = view.amountNote?.text ?? (view.amountInvalid ? m.rowAmountInvalid : undefined);

    return (
        <YStack gap="$3">
            {view.reviewNotice !== undefined && (
                <ReviewNotice notice={view.reviewNotice} focus={view.noticeFocus} m={m} />
            )}
            <YStack gap="$1">
                <DesignText typeRole="caption" color="$inkMuted">
                    {m.rowCountedAsLabel}
                </DesignText>
                {/* One line: a long food wraps beside Change, and Change keeps its own size, its label whole (designer
                    ruling 2026-11-11). */}
                <XStack flexWrap="nowrap" alignItems="center" gap="$2">
                    <DesignText typeRole="body" color="$ink" flexShrink={1} flexGrow={1}>
                        {view.food}
                    </DesignText>
                    {view.onChangeFood !== undefined && (
                        <YStack flexShrink={0}>
                            <Button
                                variant={view.reviewNotice !== undefined ? 'secondary' : 'ghost'}
                                onPress={view.onChangeFood}
                            >
                                {m.rowChange}
                            </Button>
                        </YStack>
                    )}
                </XStack>
            </YStack>
            <XStack
                flexDirection={stacked ? 'column' : 'row'}
                flexWrap={stacked ? 'nowrap' : 'wrap'}
                alignItems={stacked ? 'stretch' : 'flex-end'}
                columnGap="$3"
                rowGap="$4"
            >
                <YStack gap="$1" {...pairedField}>
                    <FieldLabel forId={view.ids.displayText} label={m.rowDisplayTextLabel} />
                    <Input
                        id={view.ids.displayText}
                        label={m.rowDisplayTextLabel}
                        value={view.displayText}
                        placeholder={view.displayTextPlaceholder}
                        onChangeText={view.onDisplayText}
                    />
                </YStack>
                <YStack gap="$1" {...pairedField}>
                    <FieldLabel forId={view.ids.note} label={m.rowNoteLabel} />
                    <Input
                        id={view.ids.note}
                        label={m.rowNoteLabel}
                        value={view.note}
                        placeholder={m.rowNotePlaceholder}
                        onChangeText={view.onNote}
                    />
                </YStack>
            </XStack>
            <XStack flexWrap="wrap" alignItems="flex-start" columnGap="$3" rowGap="$4">
                <YStack gap="$1">
                    <XStack flexWrap="wrap" alignItems="flex-end" columnGap="$3" rowGap="$4">
                        <YStack gap="$1" testID="ingredientAmountColumn">
                            <FieldLabel forId={view.ids.amount} label={m.rowAmountLabel} />
                            <XStack alignItems="center" gap="$2">
                                <AmountField
                                    id={view.ids.amount}
                                    value={view.amountLow}
                                    invalid={view.amountInvalid}
                                    note={amountHint}
                                    onChange={view.onAmountLow}
                                    onBlur={view.onAmountLowBlur}
                                    focus={view.amountFocus}
                                    accessibleName={m.rowAmountLabel}
                                />
                                {view.rangeShown ? (
                                    <>
                                        <DesignText aria-hidden typeRole="body" color="$inkMuted">
                                            {m.rowAmountTo}
                                        </DesignText>
                                        <AmountField
                                            id={view.ids.amountHigh}
                                            value={view.amountHigh}
                                            invalid={view.amountInvalid}
                                            note={amountHint}
                                            onChange={view.onAmountHigh}
                                            onBlur={view.onAmountHighBlur}
                                            focus={view.amountHighFocus}
                                            accessibleName={m.rowAmountHighLabel}
                                        />
                                    </>
                                ) : null}
                            </XStack>
                        </YStack>
                        <YStack gap="$1" width={112}>
                            <Combobox
                                id={view.ids.unit}
                                label={m.rowUnitLabel}
                                listLabel={m.rowUnitListLabel}
                                value={view.unit}
                                onValueChange={view.onUnit}
                                groups={[
                                    {
                                        key: 'units',
                                        options: view.unitSuggestions.map((unit) => ({ key: unit, label: unit })),
                                    },
                                ]}
                                onSelect={view.onUnit}
                                countAnnouncement=""
                            />
                        </YStack>
                    </XStack>
                    {view.amountNote !== undefined && (
                        <DesignText
                            nativeID={view.amountNote.id}
                            testID="ingredientAmountNote"
                            typeRole="caption"
                            color="$dangerText"
                        >
                            {view.amountNote.text}
                        </DesignText>
                    )}
                </YStack>
                <YStack gap="$1" minWidth={160} flexGrow={1} flexBasis={160}>
                    <FieldLabel forId={view.ids.prep} label={m.rowPrepLabel} />
                    <Input id={view.ids.prep} label={m.rowPrepLabel} value={view.prep} onChangeText={view.onPrep} />
                </YStack>
            </XStack>
            <XStack flexWrap="wrap">
                {view.rangeShown ? (
                    <Button variant="ghost" onPress={view.onRemoveRange}>
                        {m.rowRemoveRange}
                    </Button>
                ) : (
                    <Button variant="ghost" icon="plus" onPress={view.onAddRange}>
                        {m.rowAddRange}
                    </Button>
                )}
            </XStack>
            {view.unitNote !== undefined && (
                <DesignText nativeID={ingredientUnitNoteId(index)} typeRole="caption" color="$inkMuted">
                    {view.unitNote}
                </DesignText>
            )}
            {view.detailsOffered && (
                <YStack gap="$3">
                    <PressScale accessibilityRole="button" expanded={view.detailsOpen} onPress={view.onToggleDetails}>
                        <YStack minHeight={48} justifyContent="center" alignSelf="flex-start">
                            <DesignText typeRole="label" color="$actionText">
                                {m.rowFoodDetails}
                            </DesignText>
                        </YStack>
                    </PressScale>
                    {view.detailsOpen && details}
                </YStack>
            )}
        </YStack>
    );
};
