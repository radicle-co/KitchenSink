'use client';

/**
 * What both apps' editor screens draw over a {@link RecipeEditorSession}: the section map (each section's real leaves),
 * the Ingredients status pollers, the heading actions (Paste a list, Paste steps), the rail foot, and the preview, upsell
 * and make-public sheets. The web `RecipeEditorContainer` and the native `RecipeEditorScreen` each carried this JSX
 * line for line (UI audit 10); every leaf it uses is already a web/native pair, so this one file serves both.
 *
 * What stays in the app, and why:
 * - how the editor is SEEDED and where its URL or route goes: the web reads `?draft=`, `?fresh=` and `#section`, and
 *   redirects a recipe the server holds; a phone has no URL, so a new recipe's draft is found again only within the
 *   session that made it (ADR-0057, blueprint A4). That is a platform difference, not drift;
 * - the photo uploader ({@link RecipeEditorSurfaceProps.renderPhotos}), which each app wires to its own picker over the
 *   editor's one photo session (`useEditorPhotos`);
 * - the navigation port, the profile read and the error reporter, which are the session's inputs.
 *
 * The uploader is drawn on a new recipe too (owner ruling U33: a photo behaves like every other field). A photo picked
 * before the recipe exists waits in the session's queue until the first checkpoint gives it an id; its bytes cannot live
 * in the device draft (ADR-0057), so the surface asks before a leave would lose it, and a finish waits for it.
 *
 * @pattern Composition — the editor's leaves arranged over one session; the app supplies the one leaf that differs
 */
import type { PaidFeatureState } from '@commise/features-account';
import { supportLinkOf } from '@commise/features-core/config/supportLink';
import { fillTemplate, pluralOf } from '@commise/i18n';
import { useLocale, useMessages } from '@commise/i18n/react';
import { Button } from '@commise/ui/button';
import { ConfirmDialog } from '@commise/ui/confirm-dialog';
import { LiveRegion } from '@commise/ui/live-region';
import { RecipeVisibility } from '@kitchensink/recipe-core';
import { useState, type FC, type ReactNode } from 'react';

import { recipeIsPublished, recipePrivateChoice, type SlotStanding } from '../actions/recipePrivateGate.js';
import { usePrivateChoice } from '../actions/usePrivateChoice.js';
import { RecipeMakePublicDialog } from '../actions/RecipeMakePublicDialog.js';
import { RecipeUpsellSheet } from '../actions/RecipeUpsellSheet.js';
import { IngredientsNutritionFoot } from '../form/IngredientsNutritionFoot.js';
import { PasteListSheet } from '../form/PasteListSheet.js';
import { PasteStepsControl } from '../form/PasteStepsControl.js';
import { RecipeBasicsFields } from '../form/RecipeBasicsFields.js';
import { RecipeIngredientsFields } from '../form/RecipeIngredientsFields.js';
import { RecipeInstructionsFields } from '../form/RecipeInstructionsFields.js';
import { PastedSourceNotice } from '../form/PastedSourceNotice.js';
import { RecipeSourceField } from '../form/RecipeSourceField.js';
import { recipeActionMessages } from '../actions/messages.js';
import { SourceStatementSheet } from '../actions/SourceStatementSheet.js';
import { PUBLISH_SHEET_SURFACE } from '../actions/sourceStatement.js';
import { useStatementSheet } from '../actions/useStatementSheet.js';
import type { SourceRowSheet } from '../form/sourceFieldProps.js';
import { RecipeVisibilityField } from '../form/RecipeVisibilityField.js';
import { publicOfferOf } from './publishBlockedCopy.js';
import { entryFieldIdOf } from '../form/fieldIds.js';
import { originalLinesOf } from '../form/wire.js';
import { pendingIngredientIds } from '../form/ingredientStatus.js';
import type { EditorSeed } from '../hooks/useRecipeEditor.js';
import { useLastDefined } from '../hooks/useLastDefined.js';
import type { PasteOrigin } from './useEditorSource.js';
import { resolveArrival, type EditorArrival, type ResolvedArrival } from './editorArrival.js';
import type { PhotoFinishBar, RecipeEditorViewProps } from './frameProps.js';
import type { UseRecipePhotoManagerResult } from '../hooks/useRecipePhotoManager.js';
import { photoMessages } from '../photos/messages.js';
import { refusedRowsOf } from '../foodPage/privateFoodsRefusal.js';
import { IngredientStatusPoller } from './IngredientStatusPoller.js';
import { editorMessages } from './messages.js';
import { PrivateFoodsRefusalSheet } from './PrivateFoodsRefusalSheet.js';
import { PublishBlockedSheet } from './PublishBlockedSheet.js';
import { draftQuantity } from '../form/quantity.js';
import { refusedLineParts } from './refusedLineText.js';
import { RecipeEditorView } from './RecipeEditorView.js';
import { RecipePreviewSheet } from './RecipePreviewSheet.js';
import { errorsStillHolding } from './gate.js';
import type { EditorSectionId } from './sections.js';
import type { RecipeEditorSession } from './useRecipeEditorSession.js';

/** What the app's photo uploader is mounted for: the recipe, and the editor's one photo session it draws. */
export interface PhotoUploaderTarget {
    /** The recipe's server id, or `null` on a new recipe not created yet: its picks wait for the id (owner ruling U33). */
    readonly recipeId: string | null;
    readonly title: string;
    readonly cuisine: string;
    /** The editor's photo session (`useEditorPhotos`): the uploader acquires files and hands them here. */
    readonly manager: UseRecipePhotoManagerResult;
}

/** Props for {@link RecipeEditorSurface}. */
export interface RecipeEditorSurfaceProps {
    /** The session the container mounted (`useRecipeEditorSession`). */
    readonly session: RecipeEditorSession;
    /** What the editor was seeded from: the saved visibility is the recipe's, a new recipe's is public. */
    readonly seed: EditorSeed;
    readonly mode: RecipeEditorViewProps['mode'];
    /** Where the device draft is kept: `tabSession` on web (D7), `disk` on mobile. */
    readonly keep: RecipeEditorViewProps['keep'];
    /** The viewer's paid-feature state, for what is SHOWN (`paidFeatureStateOf`). */
    readonly paidFeatures: PaidFeatureState;
    /** The profile's own answer, for what will be SENT (`knownPaidFeaturesOf`); never the display's fail-closed `hidden`. */
    readonly knownPaidFeatures: Exclude<PaidFeatureState, 'loading'> | undefined;
    /** Where the cook stands on private slots (`useRecipePrivate`), from the server's read. */
    readonly slotStanding: SlotStanding;
    /** The app's photo uploader, over the editor's photo session. Drawn on a new recipe too. */
    readonly renderPhotos: (target: PhotoUploaderTarget) => ReactNode;
    /**
     * Where a deep link opens: a section, and optionally one ingredient line (`#ingredients/{version}.{position}`, or the
     * native params). The section is jumped to once on mount (blueprint A16); the line's address is turned into the
     * draft's own key ONCE, on the first render, and its row opens.
     */
    readonly arrival?: EditorArrival;
    /** Leave the editor (×). The session has already checkpointed the exit. */
    readonly onClose: () => void;
    /** "Check My recipes": from an unknown create's alert, and after a Discard. */
    readonly onOpenMyRecipes: () => void;
    /**
     * Where a leave that would lose photos is asked about. `inPage` (web): the page asks before every exit it hands the
     * app, × and "My recipes", which are client-side navigations no browser prompt sees. `byNavigator` (native): the
     * route's guard (`PreventLeave`) catches every removal of the screen, so the page must not ask a second time.
     */
    readonly leaveAsk: 'inPage' | 'byNavigator';
    /**
     * Open a food's page (the row's `⋯ Open food`, and the refusal's Open food). Web opens a new tab so the draft stays here;
     * native pushes the page above the editor. Absent when the app has no such page.
     */
    readonly onOpenFood?: (foodId: string) => void;
    /** The app leaves this editor in place when it opens a food (native pushes a screen over it): the refusal then closes first. */
    readonly foodOpensOverEditor?: boolean;
    /** The configured support page address (`supportLinkOf` adds the recipe): a locked Source row links to it. Absent, no link. */
    readonly supportAddress?: string;
}

/** The editor page over its session. */
export const RecipeEditorSurface: FC<RecipeEditorSurfaceProps> = ({
    session,
    seed,
    mode,
    keep,
    paidFeatures,
    knownPaidFeatures,
    slotStanding,
    renderPhotos,
    arrival,
    onClose,
    onOpenMyRecipes,
    leaveAsk,
    onOpenFood,
    foodOpensOverEditor = false,
    supportAddress,
}) => {
    const { editor, paste, photos, source } = session;
    const photoCopy = useMessages(photoMessages);
    // The cook's own words for the lines that need review, from the server read the draft was seeded from: display only
    // (never the draft), and keyed by line key, which stays right when lines are later added or removed.
    const [originalLines] = useState(() =>
        seed.recipe === undefined ? undefined : originalLinesOf(seed.recipe, editor.lineKeyAt),
    );
    // The link's address is read against the editor's keys ONCE. A later render never re-resolves it: the keys move as the
    // cook edits, and the row that opened is the one the link meant.
    const [arrived] = useState<ResolvedArrival | undefined>(() =>
        arrival === undefined
            ? undefined
            : resolveArrival(
                  arrival,
                  editor.lineKeyAt,
                  editor.values.ingredients.map((line) => line.key),
              ),
    );
    // ⛔ READ FROM THE ENTRY AS IT IS NOW: the editor learns the entry's text only at a press (`errorsStillHolding`).
    const { pending } = session.rowEditor.entry;
    const pendingFieldId = pending === undefined ? undefined : entryFieldIdOf(pending.target);
    const errors = errorsStillHolding(editor.refusedFields, editor.values, session.rowEditor.entry.pendingEntryText);
    const {
        ingredients: ingredientsCopy,
        source: sourceCopy,
        visibility: visibilityCopy,
    } = useMessages(editorMessages);
    const locale = useLocale();
    const { publicConfirm } = useMessages(recipeActionMessages);
    const statementSheet = useStatementSheet({
        locale,
        surface: PUBLISH_SHEET_SURFACE,
        recipeConfirmed: editor.storedRecipe?.sourceConfirmed === true,
        onAnswer: editor.answerStatement,
    });
    // ADR-0100: the Source row's own sheet. `rowSheet` is which of its three purposes is open; the sheet is the same one.
    const [downgraded, setDowngraded] = useState<{ readonly text: string; readonly n: number } | undefined>(undefined);
    const [rowSheet, setRowSheet] = useState<SourceRowSheet | undefined>(undefined);
    // The downgrade's focus waits for the sheet to leave: the cook's focus is on its Confirm until then, and focus never moves from there.
    const [focusedDowngrade, setFocusedDowngrade] = useState(0);
    const rowStatementSheet = useStatementSheet({
        locale,
        surface: rowSheet ?? 'firstAnswer',
        recipeConfirmed: editor.storedRecipe?.sourceConfirmed === true,
        onAnswer: (write) => {
            if (rowSheet === undefined) {
                return;
            }

            // AE19: a downgrade makes the recipe private, and a cook with every slot used is told here, before anything is sent.
            if (
                rowSheet === 'downgrade' &&
                recipePrivateChoice(privateChoice.field.facts, privateChoice.field.heldVisibility, write.visibility) ===
                    'slotsFull'
            ) {
                rowStatementSheet.dispatch({ type: 'failed' });

                return;
            }

            editor.answerRowStatement(write, rowSheet);
            setRowSheet(undefined);

            const { statement } = write;

            if (rowSheet === 'downgrade' && statement !== undefined && 'citation' in statement) {
                setDowngraded((previous) => ({
                    text: fillTemplate(sourceCopy.announceDowngrade, { answer: statement.citation }),
                    n: (previous?.n ?? 0) + 1,
                }));
            }
        },
    });
    const askHref = editor.recipeId === undefined ? undefined : supportLinkOf(supportAddress, editor.recipeId);
    // Kept while the sheet closes, so its words do not change under its own animation.
    const blocked = useLastDefined(editor.publishBlocked);
    // E1 + plan 2026-10-14-009 D14, amended by ADR-0073: Private within the cook's slots (the count is the server's, shown
    // here and refused with its ways forward when none is left); for an imported public-web recipe still from the viewer's
    // paid features alone. "Saved" is what the server held when the editor opened (a new recipe is public), so a choice
    // back to it needs no slot and no entitlement.
    const privateChoice = usePrivateChoice({
        state: paidFeatures,
        knownPaidFeatures,
        // ⛔ The DRAFT's rule (ADR-0089), not the stored one: a link the cook has just pasted makes the draft private only, and
        // taking the source off gives its slots back. The session reads it from the draft and the recipe the editor opened with.
        rule: source.privateRule,
        standing: slotStanding,
        // ADR-0073 section 12: a draft holds no slot, so the field counts and refuses nothing for one. A Publish that
        // needs a slot asks in the blocked-publish dialog instead (owner ruling 2026-10-26).
        // `published` is the recipe's STATUS, not its lifecycle: a published recipe sent back to draft keeps its lifecycle
        // (versions) but holds no slot.
        publication: { published: recipeIsPublished(seed.recipe) },
        saved: seed.recipe?.visibility ?? RecipeVisibility.PUBLIC,
        values: editor.values,
        onChange: editor.setValues,
    });

    // F6: the server's refusal of a public recipe that holds a private food. The refused write is already dropped from the
    // outbox (`useRecipeEditor`), so the lines come from the editor and name the draft's rows by food. Each refusal has its own
    // count, so a sheet the cook dismissed opens again when the next Publish is refused.
    const refusal = editor.privateFoodRefusal;
    const refusedRows = refusal === undefined ? [] : refusedRowsOf(refusal.lines, editor.values);
    const [dismissedCount, setDismissedCount] = useState<number | undefined>(undefined);
    const refusalOpen = refusal !== undefined && refusedRows.length > 0 && dismissedCount !== refusal.count;
    const dismissRefusal = (): void => setDismissedCount(refusal?.count);
    const refusedLines = refusedRows.flatMap((index) => {
        const line = editor.values.ingredients[index];

        return line?.foodId === undefined
            ? []
            : [
                  {
                      rowId: line.key,
                      foodId: line.foodId,
                      ...refusedLineParts({ ...line, quantity: draftQuantity(line) }, locale),
                  },
              ];
    });

    // Whether a pasted link can still become the Source: false once it cannot be corrected (the curator's text, a paid site, a clone's).
    const offersSource =
        source.row.kind !== 'locked' && source.row.kind !== 'lockedAnswer' && source.row.kind !== 'hidden';
    // What a paste did to the Source, drawn under the paste control the cook used; Remove only where it can be undone.
    const noticeUnder = (origin: PasteOrigin): ReactNode =>
        source.notice?.origin === origin ? (
            <PastedSourceNotice
                text={source.notice.text}
                {...(source.notice.kind === 'set' ? { onRemove: () => source.remove('notice') } : {})}
            />
        ) : null;

    // A finish waiting for its photos (`useEditorPhotos`): the action bar's line and its one control.
    const photoFinish: PhotoFinishBar | undefined =
        photos.finish === undefined
            ? undefined
            : {
                  line:
                      photos.finish.kind === 'failed'
                          ? pluralOf(photoCopy.drainFailed, photos.finish.count, locale)
                          : photoCopy.drainNotice,
                  danger: photos.finish.kind === 'failed',
                  actionLabel: photoCopy.finishWithout,
                  onAction: photos.finishWithout,
                  focusRequested: photos.finishFocusRequested,
                  onFocusRequestHandled: photos.onFinishFocusHandled,
              };

    // × (`requestLeave`: its `proceed` checkpoints the exit, then closes) and "My recipes". On web the page asks first. On
    // native the route guard asks, so × while a photo is at risk only navigates: a cook who answers Stay has not left, and
    // the session's unmount runs the exit checkpoint for a leave that goes ahead (see `leaveAsk`). So on that one branch
    // `proceed` is NOT called: the checkpoint it would run belongs to the unmount instead.
    const requestLeave = (proceed: () => void): void => {
        if (leaveAsk === 'inPage') {
            photos.leave.request(proceed);
        } else if (photos.atRisk) {
            onClose();
        } else {
            proceed();
        }
    };

    const openMyRecipes = (): void => {
        if (leaveAsk === 'inPage') {
            photos.leave.request(onOpenMyRecipes);
        } else {
            onOpenMyRecipes();
        }
    };

    const sections: Readonly<Record<EditorSectionId, ReactNode>> = {
        details: (
            <RecipeBasicsFields
                values={editor.values}
                errors={errors}
                onChange={editor.setValues}
                onFieldBlur={session.blur}
            />
        ),
        ingredients: (
            <>
                {pendingIngredientIds(editor.values).map((id) => (
                    <IngredientStatusPoller key={id} ingredientId={id} onStatus={session.applyLineStatus} />
                ))}
                {noticeUnder('ingredients')}
                <RecipeIngredientsFields
                    values={editor.values}
                    errors={errors}
                    onChange={editor.setValues}
                    nutrition={session.nutrition}
                    lookupRetry={session.lookupRetry}
                    rowEditor={session.rowEditor}
                    rowEditHold={session.rowEditHold}
                    paste={paste.view}
                    {...(originalLines === undefined ? {} : { originalLines })}
                    {...(arrived?.line === undefined ? {} : { arrivalLine: arrived.line })}
                    {...(onOpenFood === undefined ? {} : { onOpenFood })}
                />
                <PasteListSheet
                    sheet={paste.sheet}
                    submitting={paste.submitting}
                    failed={paste.failed}
                    offersSource={offersSource}
                />
            </>
        ),
        steps: (
            <>
                {noticeUnder('steps')}
                <RecipeInstructionsFields
                    values={editor.values}
                    errors={errors}
                    onChange={editor.setValues}
                    onFieldBlur={session.blur}
                />
            </>
        ),
        photos: (
            <>
                {renderPhotos({
                    recipeId: editor.recipeId ?? null,
                    title: editor.values.title,
                    cuisine: editor.values.cuisine,
                    manager: photos.manager,
                })}
                {/* Waiting for photos after the finish, the recipe is already sent: a source or visibility change now would be lost. */}
                {photoFinish === undefined ? (
                    <>
                        <RecipeSourceField
                            row={source.row}
                            onChange={source.onChange}
                            onTouched={source.onTouched}
                            onRemove={() => source.remove()}
                            onAsk={(sheet) => {
                                rowStatementSheet.reset();
                                setRowSheet(sheet);
                            }}
                            askHref={askHref}
                            focusSignal={focusedDowngrade}
                        />
                        {/* Kept mounted: the first refusal is a change of its signal, so it takes focus and the scroll. */}
                        <PastedSourceNotice
                            text={editor.sourceLockRefused ? sourceCopy.lockedRefused : ''}
                            focusSignal={editor.sourceLockRefusals}
                        />
                        <RecipeVisibilityField
                            values={editor.values}
                            onChange={editor.setValues}
                            publicRefusal={editor.publicRefusal}
                            focusSignal={source.visibilityFocus}
                            {...(editor.confirmLineShown ? { confirmLine: publicConfirm.line } : {})}
                            {...privateChoice.field}
                            onPremiumRequired={privateChoice.onPremiumRequired}
                            onConfirmPublic={privateChoice.onConfirmPublic}
                            // The refusal's "Make a private recipe public" and "Delete a private recipe": either frees a slot
                            // in the cook's recipes (the session checkpoints the draft as the cook leaves).
                            onFreeASlot={openMyRecipes}
                        />
                    </>
                ) : null}
                {/* What a paste did to the Source, spoken once per paste (the occurrence changes for a repeat). */}
                <LiveRegion politeness="polite" visuallyHidden occurrence={source.notice?.n ?? 0}>
                    {source.notice?.text ?? ''}
                </LiveRegion>
                {/* A lock refusal, spoken once for each (the occurrence changes for a repeat). */}
                <LiveRegion politeness="polite" visuallyHidden occurrence={editor.sourceLockRefusals}>
                    {editor.sourceLockRefused ? sourceCopy.lockedRefused : ''}
                </LiveRegion>
                {/* Said once after a confirmed "I wrote this" became a cookbook or paid website. */}
                <LiveRegion politeness="polite" visuallyHidden occurrence={downgraded?.n ?? 0}>
                    {downgraded?.text ?? ''}
                </LiveRegion>
            </>
        ),
    };

    return (
        <>
            <RecipeEditorView
                editor={editor}
                mode={mode}
                keep={keep}
                pendingEntryText={session.rowEditor.entry.pendingEntryText}
                pendingEntryFieldId={pendingFieldId}
                pastePending={paste.pending}
                pasteReading={paste.reading}
                pasteNeedsYou={paste.needYou}
                pasteAdded={paste.added}
                openChoices={paste.openChoices}
                sections={sections}
                // §7.2 and §7.5.6: the rail's foot shows the Ingredients total too, from the same draft and read.
                railFooter={<IngredientsNutritionFoot values={editor.values} nutrition={session.nutrition} />}
                headingActions={{
                    ...(paste.inHeading
                        ? {
                              ingredients: (
                                  <Button
                                      variant="ghost"
                                      icon="clipboardPaste"
                                      focusRequested={source.pasteFocus === 'ingredients'}
                                      onFocusRequestHandled={source.onPasteFocusHandled}
                                      onPress={paste.open}
                                  >
                                      {ingredientsCopy.pasteList}
                                  </Button>
                              ),
                          }
                        : {}),
                    steps: (
                        <PasteStepsControl
                            onAdd={session.appendSteps}
                            onSource={(extraction) => source.applyPasted(extraction, 'steps')}
                            offersSource={offersSource}
                            focusRequested={source.pasteFocus === 'steps'}
                            onFocusHandled={source.onPasteFocusHandled}
                        />
                    ),
                }}
                {...(arrived === undefined ? {} : { arrival: arrived })}
                onClose={onClose}
                requestLeave={requestLeave}
                onPreview={session.preview.show}
                onRefused={session.rowEditor.refused}
                onOpenMyRecipes={openMyRecipes}
                {...(photoFinish === undefined ? {} : { photoFinish })}
                photosAtRisk={photos.atRisk}
            />
            <ConfirmDialog
                open={photos.leave.open}
                title={photoCopy.leaveTitle}
                body={pluralOf(
                    photos.waitingForTitle ? photoCopy.leaveBodyNoTitle : photoCopy.leaveBody,
                    photos.atRiskCount,
                    locale,
                )}
                confirm={{ label: photoCopy.leaveConfirm, icon: 'trash' }}
                keep={{ label: photoCopy.leaveKeep }}
                onConfirm={photos.leave.confirm}
                onKeep={photos.leave.stay}
            />
            <RecipePreviewSheet
                open={session.preview.open}
                recipe={session.preview.recipe}
                onClose={session.preview.hide}
            />
            <RecipeUpsellSheet {...privateChoice.sheet} />
            <RecipeMakePublicDialog {...privateChoice.confirm} />
            {refusedLines.length === 0 ? null : (
                <PrivateFoodsRefusalSheet
                    open={refusalOpen}
                    door={recipeIsPublished(seed.recipe) ? 'save' : 'publish'}
                    canGoPrivate={privateChoice.field.privateRefusal === undefined}
                    lines={refusedLines}
                    onOpenFood={(foodId) => {
                        if (foodOpensOverEditor) {
                            dismissRefusal();
                        }

                        onOpenFood?.(foodId);
                    }}
                    onSendAsPrivate={() => {
                        dismissRefusal();
                        editor.setValues({ ...editor.values, visibility: RecipeVisibility.PRIVATE });

                        // The refused write is gone, so this sends the draft as it now is.
                        if (recipeIsPublished(seed.recipe)) {
                            editor.saveChanges(session.rowEditor.entry.pendingEntryText);
                        } else {
                            editor.publish(session.rowEditor.entry.pendingEntryText);
                        }
                    }}
                    onClose={dismissRefusal}
                />
            )}
            <SourceStatementSheet
                open={editor.statementAsk}
                surface={PUBLISH_SHEET_SURFACE}
                recipeConfirmed={editor.storedRecipe?.sourceConfirmed === true}
                state={statementSheet.state}
                dispatch={statementSheet.dispatch}
                onConfirm={statementSheet.confirm}
                onDismiss={() => {
                    editor.dismissStatement();
                    statementSheet.reset();
                }}
            />
            <SourceStatementSheet
                open={rowSheet !== undefined}
                surface={rowSheet ?? 'firstAnswer'}
                recipeConfirmed={editor.storedRecipe?.sourceConfirmed === true}
                {...(privateChoice.field.facts.standing.kind === 'full'
                    ? {
                          failureText: fillTemplate(visibilityCopy.slotsFull, {
                              total: privateChoice.field.facts.standing.limit,
                          }),
                      }
                    : {})}
                state={rowStatementSheet.state}
                dispatch={rowStatementSheet.dispatch}
                onConfirm={rowStatementSheet.confirm}
                onDismissed={() => {
                    setFocusedDowngrade(downgraded?.n ?? 0);
                }}
                onDismiss={() => {
                    setRowSheet(undefined);
                    rowStatementSheet.reset();
                }}
            />
            {blocked === undefined ? null : (
                <PublishBlockedSheet
                    open={editor.publishBlocked !== undefined}
                    slotTotal={
                        blocked.total !== undefined
                            ? blocked.total
                            : slotStanding.kind === 'full' || slotStanding.kind === 'open'
                              ? slotStanding.limit
                              : undefined
                    }
                    onKeepDraft={editor.keepAsDraft}
                    // ⛔ A recipe whose Public is refused can only be private (ADR-0089, board P6): the ask has no such control. One
                    // function (`publicRefusalOf`) decides every Public offer; a web page keeps its own words.
                    {...publicOfferOf(editor.publicRefusal, editor.publishAsPublic)}
                />
            )}
        </>
    );
};
