/**
 * Fixture: a `SourceRowBinding` for the Source row's tests, with a spy for each command. `over` replaces any field.
 */
import { vi } from 'vitest';

import type { SourceRowBinding } from '../form/sourceRowContext.js';

/**
 * @param over - Fields to replace.
 * @returns A binding for an empty row, with no support address and no focus request.
 */
export function makeSourceRowBinding(over: Partial<SourceRowBinding> = {}): SourceRowBinding {
    return {
        row: { kind: 'empty', text: '' },
        onChange: vi.fn(),
        onTouched: vi.fn(),
        onRemove: vi.fn(),
        onAsk: vi.fn(),
        askHref: undefined,
        focusSignal: 0,
        ...over,
    };
}
