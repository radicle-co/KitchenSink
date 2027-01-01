'use client';

/**
 * @module @commise/features-recipes/editor — the web one-page recipe editor (build spec §7; owner decisions D1, D2, D3,
 * D12): the header, the section index, the four sections, the action bar and the notices, over the editor's lifecycle
 * (`useRecipeEditor`). Create and edit are this one page.
 *
 * ORCHESTRATION of the page: it owns the page's one `ScrollHost`, and draws what `useEditorPage` decides (the statuses
 * from the one validator, the chrome, the checkpoints, the announcements, the commands). The web adds only what the
 * browser alone has: work the server does not hold yet arms the browser's own unload prompt (D7), the
 * popups keep clear of the sticky chrome (the header and the index box stuck under it), and when the header and the
 * action bar together are taller than half the viewport (`compactHeightLayout.md` A1) the bar scrolls with the page and
 * the section bar hides (build spec §7.1). The sections' bodies are the container's, which owns their data.
 *
 * No back-to-top control (D3). The editor's glass is its action bar only (D12). × never asks (Settled 24).
 *
 * @pattern Mediator — the page's chrome, sections and scroll spy coordinated around the editor's lifecycle
 */
import { ConfirmDialog } from '@commise/ui/confirm-dialog';
import { LiveRegion } from '@commise/ui/live-region';
import { PopupInsetsProvider, useResizeWatch } from '@commise/ui/popup-insets';
import { usePinnedFooter } from '@commise/ui/pinned-footer';
import { ScrollHost } from '@commise/ui/scroll-host';
import { SectionIndex } from '@commise/ui/section-index';
import { useCallback, type CSSProperties, type FC } from 'react';

import { MainColumn } from '../layout/MainColumn.js';
import { RecipeConflictView } from '../versions/RecipeConflictView.js';
import { readChromeInsets } from './chromeInsets.js';
import { EditorActionBar } from './EditorActionBar.js';
import { EDITOR_GUTTER } from './editorGutter.js';
import { EditorHeader } from './EditorHeader.js';
import { FailureAlert } from './FailureAlert.js';
import { PublishLine } from './PublishLine.js';
import { PublishOpenChoicesSheet } from './PublishOpenChoicesSheet.js';
import { ResumeNotice } from './ResumeNotice.js';
import { UnmatchedNote } from './UnmatchedNote.js';
import { EditorSection } from './EditorSection.js';
import {
    EDITOR_ACTION_BAR_ID,
    EDITOR_INDEX_ID,
    EDITOR_TOP_CHROME_IDS,
    type RecipeEditorViewProps,
} from './frameProps.js';
import { EDITOR_SECTIONS } from './sections.js';
import { closingTabLosesWork } from './saveStatus.js';
import { editorPageStays, useEditorPage } from './useEditorPage.js';
import { useEditorScrollPadding } from './useEditorScrollPadding.js';
import { useUnloadGuard } from './useUnloadGuard.js';

/** The frame's inline style: the one custom property the section index's sticky offsets read (`SectionIndex`). */
type TopChromeStyle = CSSProperties & Record<'--top-chrome', string>;

/** How far below the viewport's top the scroll spy's activation line sits: under the header and the index bar. */
const ACTIVATION_OFFSET_PX = 120;

/**
 * The web one-page recipe editor.
 *
 * @componentKind orchestration
 */
export const RecipeEditorView: FC<RecipeEditorViewProps> = (props) => {
    const { editor } = props;

    if (
        !editorPageStays({
            status: editor.state.status,
            finishing: props.photoFinish !== undefined,
            photosAtRisk: props.photosAtRisk,
        })
    ) {
        return null;
    }

    if (editor.state.status === 'conflict') {
        const conflict = editor.state;

        // The frame owns the page gutter (a focused task's `<main>` gives none): the conflict view is drawn before the
        // frame, so it takes the gutter here, as the load and error states do (E9).
        return (
            <div className={`${EDITOR_GUTTER} pb-[var(--snackbar-room,0px)]`}>
                <RecipeConflictView
                    server={conflict.server}
                    {...(conflict.base === undefined ? {} : { base: conflict.base })}
                    diff={conflict.diff}
                    versionsBehind={conflict.versionsBehind}
                    neverPublished={conflict.neverPublished}
                    isResolving={conflict.isResolving}
                    selections={conflict.mergeSelections}
                    onSelectionsChange={editor.resolutions.setMergeSelections}
                    onKeepServer={editor.resolutions.keepServer}
                    onOverwrite={editor.resolutions.overwrite}
                    onMerge={editor.resolutions.merge}
                    onDiscardAndClose={editor.discardAndClose}
                />
            </div>
        );
    }

    return (
        <ScrollHost sections={EDITOR_SECTIONS} activationOffset={ACTIVATION_OFFSET_PX}>
            <EditorPage {...props} />
        </ScrollHost>
    );
};

/** The page under its `ScrollHost`. */
const EditorPage: FC<RecipeEditorViewProps> = (props) => {
    const { editor, keep, sections, headingActions, railFooter, onPreview, photoFinish } = props;
    const page = useEditorPage(props);
    const { m, chrome, entries } = page;
    // A1: the header is stuck to the viewport's top, so the viewport is the frame.
    const pinning = usePinnedFooter({ frame: 'viewport' });
    const { draining, shownSections } = page;

    // Closing the tab loses whatever the server does not hold yet: the draft and the outbox live in the tab (D7), and a
    // photo's bytes live nowhere else.
    useUnloadGuard(
        closingTabLosesWork({
            keep,
            status: editor.saveStatus,
            lifecycle: editor.lifecycle,
            values: editor.values,
            photosAtRisk: props.photosAtRisk,
        }),
    );

    useEditorScrollPadding({ pinned: !pinning.unpinned, height: pinning.footerHeight, topHeight: pinning.topHeight });

    const readInsets = useCallback(() => readChromeInsets(EDITOR_TOP_CHROME_IDS, EDITOR_ACTION_BAR_ID), []);
    const watchInsets = useResizeWatch(pinning.footer);
    // The snackbar's room (#642). It stands above a pinned bar, which then stays under the snackbar at the page's end,
    // and under an unpinned one. Its negative margin cancels the column's gap, so with no snackbar it takes no space.
    const snackbarRoom = <div aria-hidden className="-mt-10 h-[var(--snackbar-room,0px)]" />;
    const [firstAction, secondAction] = chrome.failure?.actions ?? [];
    // The section bar sticks at the header's height. The class is the fallback until the header is measured, so the server
    // render and the first client render agree; a header that wraps (a status line, 200% text) then moves the bar down.
    const frameStyle: TopChromeStyle | undefined =
        pinning.topHeight > 0 ? { '--top-chrome': `${String(pinning.topHeight)}px` } : undefined;

    return (
        <PopupInsetsProvider reader={readInsets} watch={watchInsets}>
            <div
                className="flex min-h-dvh flex-col bg-canvas [--top-chrome:3.5rem]"
                style={frameStyle}
                // ADR-0095: a paste into any field of the page is content the cook did not write here.
                onPasteCapture={() => editor.setField('pasted', true)}
            >
                <EditorHeader
                    placeRef={pinning.topRef}
                    title={chrome.title}
                    status={chrome.status.text}
                    closeLabel={m.close}
                    onClose={page.close}
                    {...(chrome.discard === undefined
                        ? {}
                        : {
                              menu: {
                                  triggerLabel: m.more,
                                  closeLabel: m.discard.keep,
                                  discardLabel: chrome.discard.menuLabel,
                                  onDiscard: page.askToDiscard,
                                  ...(chrome.discard.unavailable === undefined
                                      ? {}
                                      : { discardUnavailable: chrome.discard.unavailable }),
                              },
                          })}
                />
                <LiveRegion politeness="polite" visuallyHidden>
                    {chrome.status.announced ? (chrome.status.text ?? '') : ''}
                </LiveRegion>
                <LiveRegion politeness="polite" visuallyHidden occurrence={page.announcement.n}>
                    {page.announcement.text}
                </LiveRegion>
                {/* The padded frame is the `main` container (a focused task's own `<main>` has no gutter), so the index rail,
                    the paste pane and every `@regular/main:` field layout read the width the content gets. */}
                <MainColumn className={`flex w-full flex-1 flex-col ${EDITOR_GUTTER}`}>
                    <div className="mx-auto flex w-full max-w-[calc(15rem+2rem+var(--container-list))] flex-1 flex-col @wide/main:flex-row @wide/main:gap-8">
                        {draining ? null : (
                            <SectionIndex
                                stickyId={EDITOR_INDEX_ID}
                                narrowHidden={pinning.unpinned}
                                label={m.index.label}
                                sheetTitle={m.index.sheetTitle}
                                sheetCloseLabel={m.index.sheetClose}
                                items={entries.items}
                                currentId={page.current}
                                barName={entries.barName}
                                {...(entries.barCount === undefined ? {} : { barCount: entries.barCount })}
                                railFooter={railFooter}
                            />
                        )}
                        <div className="flex w-full max-w-list min-w-0 flex-1 flex-col gap-10 pt-6">
                            {chrome.resumeBody !== undefined && (
                                <ResumeNotice
                                    body={chrome.resumeBody}
                                    saveLabel={m.resume.save}
                                    discardLabel={m.resume.discard}
                                    onSave={page.finish}
                                    onDiscard={page.askToDiscard}
                                    {...(chrome.discard?.unavailable === undefined
                                        ? {}
                                        : { discardUnavailable: chrome.discard.unavailable })}
                                />
                            )}
                            {shownSections.map((section) => (
                                <EditorSection
                                    key={section}
                                    id={section}
                                    title={m.index.sections[section]}
                                    current={page.current === section}
                                    {...(headingActions?.[section] === undefined
                                        ? {}
                                        : { action: headingActions[section] })}
                                >
                                    {section === 'photos' && page.publishNote !== undefined && (
                                        <UnmatchedNote text={page.publishNote} />
                                    )}
                                    {section === 'photos' &&
                                        page.publishNote === undefined &&
                                        page.readyLine !== undefined && (
                                            <PublishLine line={page.readyLine} onJump={page.goToSection} />
                                        )}
                                    {sections[section]}
                                </EditorSection>
                            ))}
                            {pinning.unpinned ? null : snackbarRoom}
                            <EditorActionBar
                                pinned={!pinning.unpinned}
                                placeRef={pinning.footerRef}
                                label={m.actionBarLabel}
                                previewLabel={m.preview}
                                onPreview={onPreview}
                                primaryLabel={chrome.primary.label}
                                onPrimary={page.finish}
                                primaryDisabled={chrome.primary.disabled || props.pastePending === true}
                                busy={chrome.primary.busy}
                                {...(chrome.fixLine === undefined ? {} : { fixLine: chrome.fixLine })}
                                {...(page.publishNote === undefined ? {} : { readyLine: page.publishNote })}
                                {...(photoFinish === undefined ? {} : { finishing: photoFinish })}
                                notice={
                                    chrome.failure === undefined || firstAction === undefined ? undefined : (
                                        <FailureAlert
                                            body={chrome.failure.body}
                                            primary={page.actionOf(firstAction)}
                                            {...(secondAction === undefined
                                                ? {}
                                                : { secondary: page.actionOf(secondAction) })}
                                        />
                                    )
                                }
                            />
                            {pinning.unpinned ? snackbarRoom : null}
                        </div>
                    </div>
                </MainColumn>
            </div>
            {chrome.discard !== undefined && (
                <ConfirmDialog
                    open={page.confirming}
                    title={chrome.discard.title}
                    body={chrome.discard.body}
                    confirm={{ label: m.discard.confirm, icon: 'trash' }}
                    keep={{ label: m.discard.keep }}
                    onConfirm={page.confirmDiscard}
                    onKeep={page.keepEditing}
                    busy={page.discarding}
                    busyLabel={m.discard.discarding}
                    {...(chrome.discard.unavailable === undefined ? {} : { unavailable: chrome.discard.unavailable })}
                />
            )}
            {page.openChoices.facts === undefined ? null : (
                <PublishOpenChoicesSheet
                    open={page.openChoices.open}
                    facts={page.openChoices.facts}
                    onChooseNow={page.openChoices.chooseNow}
                    onPublishAnyway={page.openChoices.publishAnyway}
                    onOpenChange={page.openChoices.setOpen}
                />
            )}
        </PopupInsetsProvider>
    );
};
