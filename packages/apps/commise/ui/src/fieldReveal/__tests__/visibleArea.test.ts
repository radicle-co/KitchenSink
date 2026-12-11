/** The visible area's pure transitions: the re-check of an unread end is armed, made due, spent and released per focus. */
import { describe, expect, it } from 'vitest';

import { areaResized, armUnreadEnd, NO_AREA, recheckRan, recheckReleased, type VisibleArea } from '../visibleArea.js';
import type { FocusRequest } from '../fieldRevealContext.js';

const first: FocusRequest = { kind: 'focus', field: { measureLayout: () => undefined } };
const second: FocusRequest = { kind: 'focus', field: { measureLayout: () => undefined } };

const laidOut: VisibleArea = { ...NO_AREA, height: 300 };
const armedForFirst: VisibleArea = { ...laidOut, recheck: { kind: 'armed', for: first } };

describe('areaResized', () => {
    it('keeps the same object when the height is unchanged', () => {
        expect(areaResized(laidOut, 300)).toBe(laidOut);
    });

    it('counts a shorter area and a taller one', () => {
        expect(areaResized(laidOut, 200)).toMatchObject({ height: 200, shrinks: 1, grows: 0 });
        expect(areaResized(laidOut, 400)).toMatchObject({ height: 400, shrinks: 0, grows: 1 });
    });

    it('counts the first layout as neither', () => {
        expect(areaResized(NO_AREA, 300)).toMatchObject({ height: 300, shrinks: 0, grows: 0 });
    });

    it('turns an armed re-check into a due one for the focus that armed it, on a growth only', () => {
        expect(areaResized(armedForFirst, 400).recheck).toEqual({ kind: 'due', for: first });
        expect(areaResized(armedForFirst, 200).recheck).toEqual({ kind: 'armed', for: first });
    });

    it('asks for nothing when no re-check is armed', () => {
        expect(areaResized(laidOut, 400).recheck).toEqual({ kind: 'idle' });
    });
});

describe('armUnreadEnd', () => {
    it('arms the re-check for the focus whose end could not be read', () => {
        expect(armUnreadEnd(laidOut, 0, true, first).recheck).toEqual({ kind: 'armed', for: first });
    });

    it('asks for the re-check at once when the area grew while the check was in flight', () => {
        const grew: VisibleArea = { ...laidOut, grows: 1 };

        expect(armUnreadEnd(grew, 0, true, first).recheck).toEqual({ kind: 'due', for: first });
    });

    it('disarms when the end was read, and keeps the same object when nothing was armed', () => {
        expect(armUnreadEnd(armedForFirst, 0, false, first).recheck).toEqual({ kind: 'idle' });
        expect(armUnreadEnd(laidOut, 0, false, first)).toBe(laidOut);
    });

    it('arms for the newer focus, never keeping the older one', () => {
        expect(armUnreadEnd(armedForFirst, 0, true, second).recheck).toEqual({ kind: 'armed', for: second });
    });
});

describe('recheckReleased', () => {
    it('drops an armed or due re-check of the released focus', () => {
        expect(recheckReleased(armedForFirst, first).recheck).toEqual({ kind: 'idle' });
        expect(recheckReleased({ ...laidOut, recheck: { kind: 'due', for: first } }, first).recheck).toEqual({
            kind: 'idle',
        });
    });

    it('keeps a re-check that belongs to another focus, and the same object when there is none', () => {
        expect(recheckReleased(armedForFirst, second)).toBe(armedForFirst);
        expect(recheckReleased(laidOut, first)).toBe(laidOut);
    });

    it('makes the next growth ask for nothing after a blur', () => {
        expect(areaResized(recheckReleased(armedForFirst, first), 400).recheck).toEqual({ kind: 'idle' });
    });
});

describe('recheckRan', () => {
    const dueForFirst: VisibleArea = { ...laidOut, recheck: { kind: 'due', for: first } };

    it('turns the due re-check of that focus into idle, so a second growth asks for nothing', () => {
        const after = recheckRan(dueForFirst, first);

        expect(after.recheck).toEqual({ kind: 'idle' });
        expect(areaResized(after, 400).recheck).toEqual({ kind: 'idle' });
    });

    it('leaves a due re-check of another focus, an armed one, and an idle area as they are', () => {
        expect(recheckRan(dueForFirst, second)).toBe(dueForFirst);
        expect(recheckRan(armedForFirst, first)).toBe(armedForFirst);
        expect(recheckRan(laidOut, first)).toBe(laidOut);
    });
});
