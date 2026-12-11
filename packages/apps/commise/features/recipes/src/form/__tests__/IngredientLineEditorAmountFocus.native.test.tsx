/**
 * A Done refused for an unreadable amount asks the Amount field for focus (designer 2026-12-11): the lower bound's own
 * request, or the upper bound's when only it cannot be read, each acknowledged once the field has taken it.
 */
import { render } from '@commise/ui/testing/tamagui';
import { cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeRowLineEditorView } from '../../__fixtures__/rowLineEditorView.js';
import { IngredientLineEditor } from '../IngredientLineEditor.native.js';
import { recipeFormMessages } from '../messages.js';

const m = recipeFormMessages.en;

afterEach(cleanup);

const base = makeRowLineEditorView();

describe('IngredientLineEditor (native) — a refused Done points at the Amount field', () => {
    it('takes the lower bound’s request and acknowledges it once', () => {
        const onHandled = vi.fn();

        render(
            <IngredientLineEditor
                view={{ ...base, amountFocus: { requested: true, onHandled } }}
                index={0}
                m={m}
                details={null}
            />,
        );

        expect(onHandled).toHaveBeenCalledOnce();
    });

    it('takes the upper bound’s request on its own field', () => {
        const low = vi.fn();
        const high = vi.fn();

        render(
            <IngredientLineEditor
                view={{
                    ...base,
                    amountFocus: { requested: false, onHandled: low },
                    amountHighFocus: { requested: true, onHandled: high },
                }}
                index={0}
                m={m}
                details={null}
            />,
        );

        expect(high).toHaveBeenCalledOnce();
        expect(low).not.toHaveBeenCalled();
    });

    it('takes nothing when no request stands', () => {
        const onHandled = vi.fn();

        render(
            <IngredientLineEditor
                view={{ ...base, amountFocus: { requested: false, onHandled } }}
                index={0}
                m={m}
                details={null}
            />,
        );

        expect(onHandled).not.toHaveBeenCalled();
    });
});
