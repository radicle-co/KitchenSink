/**
 * @module @commise/features-recipes/form — `RecipeSourceField` (native): the Source row in Photos & publish (ADR-0089,
 * ADR-0100), the React Native leaf of `./RecipeSourceField.tsx`, on the same row model and the same copy.
 * It reads its binding from `SourceRowContext` (the editor surface provides it), decides which row to draw and nests it; each row is a render component with its own words and its
 * one command. React Native has no declarative link, so opening an address is injected as `onOpen`, which defaults to the
 * platform's URL opener.
 *
 * @pattern Visitor — an exhaustive switch over the discriminated union `SourceFieldView` (`sourceFieldViewOf`)
 * @pattern Adapter — `onOpen` wraps the platform's URL opener
 */
import { useMessages } from '@commise/i18n/react';
import type { FC } from 'react';

import { recipeActionMessages } from '../actions/messages.js';
import { openExternalUrl } from '../detail/openExternalUrl.native.js';
import { editorMessages } from '../editor/messages.js';
import { SourceAnsweredRow } from './SourceAnsweredRow.native.js';
import { SourceInputRow } from './SourceInputRow.native.js';
import { SourceLockedAnswerRow } from './SourceLockedAnswerRow.native.js';
import { SourceLockedLinkRow } from './SourceLockedLinkRow.native.js';
import { SourceOwnRow } from './SourceOwnRow.native.js';
import { sourceFieldViewOf } from './sourceFieldView.js';
import { useSourceRow } from './sourceRowContext.js';
import type { RecipeSourceFieldNativeProps } from './sourceFieldProps.js';

/**
 * The Source row.
 *
 * @componentKind orchestration
 */
export const RecipeSourceField: FC<RecipeSourceFieldNativeProps> = ({ onOpen = openExternalUrl }) => {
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
                    onOpen={onOpen}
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
                <SourceLockedLinkRow
                    site={view.site}
                    url={view.url}
                    {...(askHref === undefined ? {} : { askHref })}
                    onOpen={onOpen}
                />
            );
        case 'lockedAnswer':
            return (
                <SourceLockedAnswerRow
                    {...(view.answer === undefined ? {} : { answer: view.answer })}
                    {...(view.citation === undefined ? {} : { citation: view.citation })}
                    {...(askHref === undefined ? {} : { askHref })}
                    onOpen={onOpen}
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
