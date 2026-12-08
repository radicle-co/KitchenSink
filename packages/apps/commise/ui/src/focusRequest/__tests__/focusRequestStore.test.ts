/**
 * The one-slot focus-request store: the latest request wins, `settle` clears only the id it names, and subscribers hear
 * each change once (decisions/0138, staff BLUEPRINT slice 1).
 */
import { describe, expect, it, vi } from 'vitest';

import { createFocusRequestStore } from '../focusRequestStore.js';

describe('createFocusRequestStore', () => {
    it('starts with nothing pending', () => {
        expect(createFocusRequestStore().isPending('a')).toBe(false);
    });

    it('holds the latest request only', () => {
        const store = createFocusRequestStore();

        store.request('a');
        store.request('b');

        expect(store.isPending('a')).toBe(false);
        expect(store.isPending('b')).toBe(true);
    });

    it('settle clears the slot while it holds that id', () => {
        const store = createFocusRequestStore();
        store.request('a');

        store.settle('a');

        expect(store.isPending('a')).toBe(false);
    });

    it('settle ignores an id that is no longer pending, so a late settle never clears a newer request', () => {
        const store = createFocusRequestStore();
        store.request('a');
        store.request('b');

        store.settle('a');

        expect(store.isPending('b')).toBe(true);
    });

    it('notifies subscribers on a change, not on a no-op, and stops after unsubscribe', () => {
        const store = createFocusRequestStore();
        const listener = vi.fn();
        const unsubscribe = store.subscribe(listener);

        store.request('a');
        store.request('a');
        store.settle('zzz');
        store.settle('a');

        expect(listener).toHaveBeenCalledTimes(2);

        unsubscribe();
        store.request('b');

        expect(listener).toHaveBeenCalledTimes(2);
    });
});

describe('createFocusRequestStore focus report (section 10)', () => {
    it('knows nothing is focused at first', () => {
        expect(createFocusRequestStore().focusedId()).toBeNull();
    });

    it('reportFocus records the focused id and notifies', () => {
        const store = createFocusRequestStore();
        const listener = vi.fn();
        store.subscribe(listener);

        store.reportFocus('a');

        expect(store.focusedId()).toBe('a');
        expect(listener).toHaveBeenCalledTimes(1);
    });

    it('reportBlur clears only while that id is the focused one', () => {
        const store = createFocusRequestStore();
        store.reportFocus('b');

        store.reportBlur('a');

        expect(store.focusedId()).toBe('b');

        store.reportBlur('b');

        expect(store.focusedId()).toBeNull();
    });

    it('does not notify when the report changes nothing', () => {
        const store = createFocusRequestStore();
        store.reportFocus('a');
        const listener = vi.fn();
        store.subscribe(listener);

        store.reportFocus('a');
        store.reportBlur('zzz');

        expect(listener).not.toHaveBeenCalled();
    });
});
