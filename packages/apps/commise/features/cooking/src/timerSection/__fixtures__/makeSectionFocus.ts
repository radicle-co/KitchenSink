import type { FocusRequestStore } from '@commise/ui/focus-request';
import { vi } from 'vitest';

/**
 * A focus store that only records what it was asked.
 *
 * @returns The part of the store the section uses.
 */
export function makeSectionFocus(): Pick<FocusRequestStore, 'request' | 'focusedId'> & {
    readonly request: ReturnType<typeof vi.fn<(id: string) => void>>;
    readonly focusedId: ReturnType<typeof vi.fn<() => string | null>>;
} {
    return { request: vi.fn<(id: string) => void>(), focusedId: vi.fn<() => string | null>(() => null) };
}
