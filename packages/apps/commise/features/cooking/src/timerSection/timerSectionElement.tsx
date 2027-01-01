/**
 * @module timerSectionElement — the timer section as elements: which bar, which rows, nested by what the view is.
 *
 * @pattern Factory — one switch over the view; the parts take words and presses only
 */
import { ScrollerArea } from '@commise/ui/fading-scroller';
import { snugButtonHeight } from '@commise/ui/button';
import { fillTemplate } from '@commise/i18n';
import type { ReactElement } from 'react';

import { timerCancelFocusId, timerPrimaryFocusId } from '../cookingFocusIds.js';
import { frameEdges, pageLayout } from '../page/pageLayout.js';
import type { CookingRoom } from '../room/cookingRoom.js';
import { isNarrowestPage, isNarrowPage } from './narrowPage.js';
import { barFit } from './barFit.js';
import { BarCountClock } from './BarCountClock.js';
import { BarCountWords } from './BarCountWords.js';
import { CancelledTrayRow } from './CancelledTrayRow.js';
import { DoneBar } from './DoneBar.js';
import { BarName } from './BarName.js';
import { BarNameOwnRow } from './BarNameOwnRow.js';
import { BarPaused } from './BarPaused.js';
import { DoneButtonsBeside } from './DoneButtonsBeside.js';
import { DoneButtonsUnder } from './DoneButtonsUnder.js';
import { DoneRowAgo } from './DoneRowAgo.js';
import { DoneRowWords } from './DoneRowWords.js';
import { DoneRowLine } from './DoneRowLine.js';
import { doneWordsInsetOf, trayRowPadOf, type FootQuestion } from './openLayout.js';
import { DoneTrayRow } from './DoneTrayRow.js';
import { PausedTrayRow } from './PausedTrayRow.js';
import { PullArea } from './PullArea.js';
import { RunningTrayRow } from './RunningTrayRow.js';
import { countingPropsOf, doneBarTextOf } from './sectionElementProps.js';
import { sectionLayoutOf } from './sectionLayout.js';
import type { TimerSectionModel } from './useTimerSection.js';
import type { BarForm } from './barFit.js';
import type { TimerBarProps } from './sectionProps.js';
import type { SectionBar } from './sectionView.js';
import type { TrayRow } from './trayRows.js';
import { OpenStrip } from './OpenStrip.js';
import { PullDownArea } from './PullDownArea.js';
import { SectionSides } from './SectionSides.js';
import { TimerBar } from './TimerBar.js';
import { TimerTray } from './TimerTray.js';
import { TrayHeading } from './TrayHeading.js';
import { TrayHeight } from './TrayHeight.js';
import { TrayRowFrame } from './TrayRowFrame.js';
import { TrayScroller } from './TrayScroller.js';

/** The room the section is drawn in. */
export interface SectionRoom {
    readonly room: CookingRoom;
    /** The Finish question, while the dock shows it. */
    readonly question?: FootQuestion;
}

/** The running or paused bar: on its own row the name stands after the count, else beside the time. */
function countingBarElement(
    bar: Extract<SectionBar, { kind: 'counting' }>,
    form: BarForm,
    frame: Pick<TimerBarProps, 'edges' | 'onPress'>,
    count: ReactElement | undefined,
): ReactElement {
    const { name, pausedWord, ...timer } = countingPropsOf(bar, form);
    const Name = form.name === 'ownRow' ? BarNameOwnRow : BarName;
    const drawnName = name === undefined ? null : <Name name={name} nameRole={form.nameRole} />;
    const paused = pausedWord === undefined ? null : <BarPaused words={pausedWord} />;

    return (
        <TimerBar {...timer} {...frame}>
            {form.name === 'ownRow' ? null : drawnName}
            {paused}
            {count}
            {form.name === 'ownRow' ? drawnName : null}
        </TimerBar>
    );
}

/** The count in the form that fits, or nothing. */
function countElement(
    count: SectionBar['count'],
    form: BarForm['count'],
    ink: 'inkMuted' | 'onRinging',
): ReactElement | undefined {
    if (count === undefined || form === 'none') {
        return undefined;
    }

    return form === 'words' ? <BarCountWords text={count.words} ink={ink} /> : <BarCountClock n={count.n} ink={ink} />;
}

function barElement(model: TimerSectionModel, { room }: SectionRoom): ReactElement | null {
    const { view, open } = model;

    if (view.kind !== 'closed') {
        return null;
    }

    const { bar } = view;
    const form = barFit(bar, { width: pageLayout(room).sectionWidth, pageWidth: room.width, scale: room.scale });
    const edges = frameEdges(room).section;
    const ink = bar.kind === 'counting' ? 'inkMuted' : 'onRinging';
    const count = countElement(bar.count, form.count, ink);
    const drawn =
        bar.kind === 'counting' ? (
            countingBarElement(bar, form, { edges, onPress: open }, count)
        ) : (
            <DoneBar {...doneBarTextOf(bar, form)} edges={edges} spoken={bar.spoken} onPress={open}>
                {count}
            </DoneBar>
        );

    return <PullArea onPull={open}>{drawn}</PullArea>;
}

function rowElement(
    model: TimerSectionModel,
    row: TrayRow,
    buttons: 'beside' | 'under',
    { narrowest, wordsInset }: { readonly narrowest: boolean; readonly wordsInset: 0 | 60 },
): ReactElement {
    const { copy } = model;
    const { tray } = copy.section;
    const { dock, alarm } = copy.cooking;
    const label = { label: row.name };
    const line = row.place.label;

    switch (row.kind) {
        case 'running':
        // falls through

        case 'paused': {
            const Row = row.kind === 'running' ? RunningTrayRow : PausedTrayRow;
            const press = row.kind === 'running' ? model.pause : model.resume;

            return (
                <Row
                    time={row.time}
                    name={row.name}
                    line={line}
                    spoken={row.spoken}
                    fraction={row.fraction}
                    toggle={{
                        focusId: timerPrimaryFocusId(row.id),
                        accessibilityLabel: fillTemplate(
                            row.kind === 'running' ? dock.pauseA11y : dock.resumeA11y,
                            label,
                        ),
                        onPress: () => {
                            press(row);
                        },
                    }}
                    cancel={{
                        focusId: timerCancelFocusId(row.id),
                        accessibilityLabel: fillTemplate(dock.cancelA11y, label),
                        onPress: () => {
                            model.cancel(row);
                        },
                    }}
                />
            );
        }

        case 'cancelled':
            return (
                <CancelledTrayRow
                    name={row.name}
                    line={tray.cancelled}
                    spoken={row.spoken}
                    refusal={row.refusal}
                    undo={{
                        focusId: timerPrimaryFocusId(row.id),
                        label: copy.common.undo,
                        accessibilityLabel: fillTemplate(tray.undoA11y, label),
                        onPress: () => {
                            model.undo(row);
                        },
                    }}
                />
            );

        case 'done': {
            const Buttons = buttons === 'under' ? DoneButtonsUnder : DoneButtonsBeside;

            return (
                <DoneTrayRow
                    name={row.name}
                    nameRole={narrowest ? 'cardTitle' : 'bodyStrong'}
                    line={narrowest ? undefined : row.ago}
                    spoken={row.spoken}
                >
                    <Buttons
                        add={{
                            label: alarm.add5,
                            accessibilityLabel: fillTemplate(tray.addA11y, label),
                            onPress: () => {
                                model.add(row);
                            },
                        }}
                        stop={{
                            focusId: timerPrimaryFocusId(row.id),
                            label: tray.stop,
                            accessibilityLabel: fillTemplate(dock.stopA11y, label),
                            onPress: () => {
                                model.stop(row);
                            },
                        }}
                    />
                    <DoneRowWords inset={wordsInset}>{narrowest ? <DoneRowAgo line={row.ago} /> : null}</DoneRowWords>
                </DoneTrayRow>
            );
        }
    }
}

/** The height of Close's row on a narrow upright page stays 48, where the button alone is taller (D201). */
const closeBleedOf = ({ width, scale }: CookingRoom): number =>
    isNarrowPage(width, scale) ? Math.max(0, snugButtonHeight(scale, 'mdSnug') - 48) / 2 : 0;

/** The row of the heading and Close. */
function headingRow({ view, copy, close }: TimerSectionModel, room: CookingRoom): ReactElement | null {
    return view.kind === 'open' ? (
        <TrayHeading
            heading={view.heading}
            close={{ label: copy.section.tray.close, onPress: close }}
            closeBleed={closeBleedOf(room)}
        />
    ) : null;
}

/**
 * The heading of the open section. Where `sectionLayoutOf` puts it beside Back and Next step, the screen draws it there.
 *
 * @param model - The mediator's view, copy and actions.
 * @param space - The room.
 * @returns The heading, or nothing while the section is closed. Pure.
 */
export function trayHeadingElement(model: TimerSectionModel, { room }: SectionRoom): ReactElement | null {
    const row = headingRow(model, room);

    return row === null ? null : <PullDownArea onPull={model.close}>{row}</PullDownArea>;
}

/**
 * The section.
 *
 * @param model - The mediator's view, copy and actions.
 * @param space - The room.
 * @returns The closed bar, the open section, or nothing without a timer. Pure.
 */
export function timerSectionElement(model: TimerSectionModel, space: SectionRoom): ReactElement | null {
    const { view, copy } = model;

    if (view.kind !== 'open') {
        return barElement(model, space);
    }

    const { buttons, heading, rowsMaxHeight } = sectionLayoutOf(view.rows, copy, space.room, space.question);
    const { start, end, strip, bar } = frameEdges(space.room).openSection;
    const narrowest = isNarrowestPage(space.room.width, space.room.scale);

    return (
        <TimerTray onClose={model.close}>
            <PullDownArea onPull={model.close}>
                <OpenStrip strip={strip} bar={bar} />
                {heading === 'ownRow' ? (
                    <SectionSides start={start} end={end}>
                        {headingRow(model, space.room)}
                    </SectionSides>
                ) : null}
            </PullDownArea>
            <TrayHeight maxHeight={rowsMaxHeight}>
                <TrayScroller label={view.heading}>
                    {view.rows.map((row, index) => (
                        // Each row is an area of the scroller of its own, so an amber row is not inside a white one.
                        <ScrollerArea key={row.id} ground={row.kind === 'done' ? 'ringing' : 'paperRaised'}>
                            {row.kind === 'done' && view.rows[index - 1]?.kind === 'done' ? <DoneRowLine /> : null}
                            <TrayRowFrame
                                start={start}
                                end={end}
                                above={trayRowPadOf(row.kind, view.rows[index - 1]?.kind, space.room)}
                            >
                                {rowElement(model, row, buttons, {
                                    narrowest,
                                    wordsInset: doneWordsInsetOf(space.room),
                                })}
                            </TrayRowFrame>
                        </ScrollerArea>
                    ))}
                </TrayScroller>
            </TrayHeight>
        </TimerTray>
    );
}
