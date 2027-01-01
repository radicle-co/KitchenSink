'use client';

/**
 * @module @commise/features-recipes/editor — `RefusedFoodLines` (web): why a public recipe is refused for a food only
 * the cook can see, and the refused lines, each with its own "Open food". It knows no window: no sheet, no title, no
 * close. Whoever shows it nests the ways out as its children.
 */
import { fillTemplate, pluralOf } from '@commise/i18n';
import { useLocale, useMessages } from '@commise/i18n/react';
import { Button } from '@commise/ui/button';
import type { FC } from 'react';

import { AmountRun } from '../form/AmountRun.js';
import { editorMessages } from './messages.js';
import { refusedLineLabel } from './refusedLineText.js';
import type { RefusedFoodLinesProps } from './privateFoodsRefusalSheetProps.js';

/**
 * The reason and the refused lines.
 *
 * @componentKind render
 */
export const RefusedFoodLines: FC<RefusedFoodLinesProps> = ({ lines, onOpenFood, children }) => {
    const { publishRefused: m } = useMessages(editorMessages);
    const locale = useLocale();

    return (
        <div className="flex flex-col gap-4">
            <p className="text-body text-ink">{pluralOf(m.why, lines.length, locale)}</p>
            <ul className="flex flex-col gap-3">
                {lines.map((line) => (
                    <li key={line.rowId} className="flex flex-col items-start gap-2">
                        <AmountRun amount={line.amount}>{line.words}</AmountRun>
                        <Button
                            variant="secondary"
                            size="md"
                            accessibilityLabel={fillTemplate(m.openFoodNameWeb, { line: refusedLineLabel(line) })}
                            onPress={() => onOpenFood(line.foodId)}
                        >
                            {m.openFood}
                        </Button>
                    </li>
                ))}
            </ul>
            <p className="text-meta text-ink-muted">{m.newTab}</p>
            {children}
        </div>
    );
};
