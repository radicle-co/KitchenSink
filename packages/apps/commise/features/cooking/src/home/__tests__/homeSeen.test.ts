import { describe, expect, it } from 'vitest';

import { NOTHING_SEEN, seenAfter, type HomeFacts, type HomeSeen } from '../homeSeen.js';

const words = { ended: 'Your {recipe} session ended.', endedUnnamed: 'A cooking session ended.' };

const facts = (over: Partial<HomeFacts> = {}): HomeFacts => ({
    ids: ['r1', 'r2'],
    titles: { r1: 'Soup', r2: 'Roast' },
    shown: true,
    undone: undefined,
    words,
    ...over,
});

const seen = (over: Partial<HomeSeen> = {}): HomeSeen => ({ ...seenAfter(NOTHING_SEEN, facts()), ...over });

describe('seenAfter (KTD11: say what the cook did not do)', () => {
    it('says nothing about the first dishes, and answers the same value while nothing changed', () => {
        const first = seen();

        expect(first.announcement.text).toBe('');
        expect(seenAfter(first, facts())).toBe(first);
    });

    it('names a dish that ended somewhere else', () => {
        const next = seenAfter(seen(), facts({ ids: ['r1'] }));

        expect(next.announcement).toEqual({ text: 'Your Roast session ended.', occurrence: 1 });
    });

    it('takes a title literally, dollars and all', () => {
        const named = seenAfter(NOTHING_SEEN, facts({ titles: { r2: 'Cake $& $$5' } }));

        expect(seenAfter(named, facts({ ids: ['r1'], titles: {} })).announcement.text).toBe(
            'Your Cake $& $$5 session ended.',
        );
    });

    it('uses the new name after a rename', () => {
        const renamed = seenAfter(seen(), facts({ titles: { r1: 'Soup', r2: 'Pork roast' } }));

        expect(seenAfter(renamed, facts({ ids: ['r1'], titles: {} })).announcement.text).toBe(
            'Your Pork roast session ended.',
        );
    });

    it('says nothing about a dish the cook ended here', () => {
        expect(seenAfter(seen({ mine: ['r2'] }), facts({ ids: ['r1'] })).announcement.text).toBe('');
    });

    it('says the next end of a dish that was open again', () => {
        const gone = seenAfter(seen({ mine: ['r2'] }), facts({ ids: ['r1'] }));
        const back = seenAfter(gone, facts());

        expect(back.mine).toEqual([]);
        expect(seenAfter(back, facts({ ids: ['r1'] })).announcement.text).toBe('Your Roast session ended.');
    });

    it('keeps a dish as the cook’s own while its End is still under way', () => {
        expect(seenAfter(seen({ mine: ['r2'] }), facts()).mine).toEqual(['r2']);
    });

    it('says nothing while Home is not shown, and nothing afterwards about what went then', () => {
        const hidden = seenAfter(seen(), facts({ ids: ['r1'], shown: false }));

        expect(hidden.announcement.text).toBe('');
        expect(seenAfter(hidden, facts({ ids: ['r1'] })).announcement.text).toBe('');
    });

    it('says nothing when there is no record, as after sign-out', () => {
        expect(seenAfter(seen(), facts({ ids: undefined })).announcement.text).toBe('');
        expect(seenAfter(seen(), facts({ ids: undefined })).ids).toEqual([]);
    });

    it('says what an Undo says, only while Home is shown', () => {
        const undone = { occurrence: 1, announcement: 'Newer session kept.' };

        expect(seenAfter(seen(), facts({ undone })).announcement.text).toBe('Newer session kept.');
        expect(seenAfter(seen(), facts({ undone, shown: false })).announcement.text).toBe('');
    });
});
