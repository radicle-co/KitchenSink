/**
 * @module timerSectionElement — the timer section as elements: which bar, which rows, nested by what the view is.
 *
 * @pattern Factory — one switch over the view; the parts take words and presses only
 */
import { fillTemplate } from '@commise/i18n';
import type { ReactElement } from 'react';

import { timerCancelFocusId, timerPrimaryFocusId } from '../cookingFocusIds.js';
import type { CookingRoom } from '../room/cookingRoom.js';
import { barFit } from './barFit.js';
import { BarCountClock, BarCountWords } from './BarCount.js';
import { CancelledTrayRow } from './CancelledTrayRow.js';
import { DoneBar } from './DoneBar.js';
import { DoneTrayRow } from './DoneTrayRow.js';
import { PausedTrayRow } from './PausedTrayRow.js';
import { PullArea } from './PullArea.js';
import { RunningTrayRow } from './RunningTrayRow.js';
import { countingPropsOf, doneBarTextOf } from './sectionElementProps.js';
import { trayHeightOf } from './trayHeight.js';
import type { TimerSectionModel } from './useTimerSection.js';
import type { TrayRow } from './trayRows.js';
import { TimerBar } from './TimerBar.js';
import { TimerTray } from './TimerTray.js';

/** The room the section is drawn in. */
export interface SectionRoom {
    readonly room: CookingRoom;
    /** The width of the section's content. */
    readonly width: number;
}

function barElement(model: TimerSectionModel, { room, width }: SectionRoom): ReactElement | null {
    const { view, open } = model;

    if (view.kind !== 'closed') {
        return null;
    }

    const { bar } = view;
    const form = barFit(bar, { width, pageWidth: room.width, scale: room.scale });
    const ink = bar.kind === 'counting' ? 'inkMuted' : 'onRinging';
    const count =
        bar.count === undefined || form.count === 'none' ? undefined : form.count === 'words' ? (
            <BarCountWords text={bar.count.words} ink={ink} />
        ) : (
            <BarCountClock n={bar.count.n} ink={ink} />
        );

    const drawn =
        bar.kind === 'counting' ? (
            <TimerBar {...countingPropsOf(bar, form)} onPress={open}>
                {count}
            </TimerBar>
        ) : (
            <DoneBar {...doneBarTextOf(bar, form)} spoken={bar.spoken} onPress={open}>
                {count}
            </DoneBar>
        );

    return <PullArea onPull={open}>{drawn}</PullArea>;
}

function rowElement(model: TimerSectionModel, row: TrayRow, buttons: 'beside' | 'under'): ReactElement {
    const { copy } = model;
    const { tray } = copy.section;
    const { dock, alarm } = copy.cooking;
    const label = { label: row.name };
    const line = row.place.label ?? '';

    switch (row.kind) {
        case 'running':
        case 'paused': {
            const Row = row.kind === 'running' ? RunningTrayRow : PausedTrayRow;
            const press = row.kind === 'running' ? model.pause : model.resume;

            return (
                <Row
                    key={row.id}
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
                    key={row.id}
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
        case 'done':
            return (
                <DoneTrayRow
                    key={row.id}
                    name={row.name}
                    line={row.ago}
                    spoken={row.spoken}
                    buttons={buttons}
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
            );
    }
}

/**
 * The section.
 *
 * @param model - The mediator's view, copy and actions.
 * @param space - The room and the section's width.
 * @returns The closed bar, the open section, or nothing without a timer. Pure.
 */
export function timerSectionElement(model: TimerSectionModel, space: SectionRoom): ReactElement | null {
    const { view, copy } = model;

    if (view.kind !== 'open') {
        return barElement(model, space);
    }

    const { buttons, maxHeight } = trayHeightOf(view.rows, copy, space);

    return (
        <TimerTray
            heading={view.heading}
            close={{ label: copy.section.tray.close, onPress: model.close }}
            maxHeight={maxHeight}
        >
            {view.rows.map((row) => rowElement(model, row, buttons))}
        </TimerTray>
    );
}
