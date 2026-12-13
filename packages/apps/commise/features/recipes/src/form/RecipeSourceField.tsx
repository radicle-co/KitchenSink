/**
 * @module @commise/features-recipes/form — `RecipeSourceField` (web): the Source row in Photos & publish (ADR-0089,
 * ADR-0100). It reads its binding from `SourceRowContext` (the editor surface provides it, so the row is its own data),
 * decides which row to draw and nests it; each row is a render component with its own words and its one command, so no
 * row takes a purpose to pick.
 *
 * The native leaf is `./RecipeSourceField.native.tsx`.
 *
 * @pattern Visitor — an exhaustive switch over the discriminated union `SourceFieldView` (`sourceFieldViewOf`)
 */
import { useMessages } from '@commise/i18n/react';
import type { FC } from 'react';

import { recipeActionMessages } from '../actions/messages.js';
import { editorMessages } from '../editor/messages.js';
import { SourceAnsweredRow } from './SourceAnsweredRow.js';
import { SourceInputRow } from './SourceInputRow.js';
import { SourceLockedAnswerRow } from './SourceLockedAnswerRow.js';
import { SourceLockedLinkRow } from './SourceLockedLinkRow.js';
import { SourceOwnRow } from './SourceOwnRow.js';
import { sourceFieldViewOf } from './sourceFieldView.js';
import { useSourceRow } from './sourceRowContext.js';

/**
 * The Source row.
 *
 * @componentKind orchestration
 */
export const RecipeSourceField: FC = () => {
    const { row, onChange, onTouched, onRemove, onAsk, askHref, focusSignal } = useSourceRow();
    const { source: m } = useMessages(editorMessages);
    const { sourceStatement: answers } = useMessages(recipeActionMessages);
    const view = sourceFieldViewOf(row, m, answers);

    switch (view.kind) {
        case 'hidden':
            return null;
        case 'own':
            return (
                <SourceOwnRow
                    answer={view.answer}
                    {...(askHref === undefined ? {} : { askHref })}
                    onChangeAnswer={() => {
                        onAsk('downgrade');
                    }}
                />
            );
        case 'openAnswered':
            return (
                <SourceAnsweredRow
                    answer={view.answer}
                    {...(view.citation === undefined ? {} : { citation: view.citation })}
                    onChangeAnswer={() => {
                        onAsk('change');
                    }}
                />
            );
        case 'locked':
            return (
                <SourceLockedLinkRow site={view.site} url={view.url} {...(askHref === undefined ? {} : { askHref })} />
            );
        case 'lockedAnswer':
            return (
                <SourceLockedAnswerRow
                    {...(view.answer === undefined ? {} : { answer: view.answer })}
                    {...(view.citation === undefined ? {} : { citation: view.citation })}
                    {...(askHref === undefined ? {} : { askHref })}
                    focusSignal={focusSignal}
                />
            );
        case 'field':
            return (
                <SourceInputRow
                    view={view}
                    onChange={onChange}
                    onTouched={onTouched}
                    onRemove={onRemove}
                    onSayWhere={() => {
                        onAsk('firstAnswer');
                    }}
                />
            );
    }
};
