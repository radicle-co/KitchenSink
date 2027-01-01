/**
 * @module timerSection/__fixtures__/makeStaleTab — a tab whose list is behind the kept record, which then refuses it.
 */
import { makeKeptStore } from '../../__fixtures__/makeKeptStore.js';
import { settle } from '../../__fixtures__/settleKept.js';
import { createTimerStore, type TimerStore } from '../../timer/timerStore.js';
import { makeRunning } from './makeSectionTimers.js';

/** Nine long timers of another recipe, so one more fills the list of ten. */
export const nineOthers = () =>
    Array.from({ length: 9 }, (_, n) => ({
        ...makeRunning({ id: `other${String(n)}`, endsAt: Date.now() + 3_600_000 }),
        recipeId: 'other',
    }));

/** A tab whose list is behind the record: another tab's tenth timer is kept, and this tab has not read it. */
export const staleTab = async () => {
    const data = new Map<string, string>();

    const tab = async (): Promise<TimerStore> => {
        const { kept } = makeKeptStore(data);
        const store = createTimerStore(undefined, kept);

        store.connect();
        await kept.scope('A');
        await settle();

        return store;
    };

    const one = await tab();

    // Nine of the ten places are taken before the second tab reads the record.
    for (const { recipeId, stepIndex, stepDigest, origin } of nineOthers()) {
        one.start({ recipeId, stepIndex, stepDigest, origin, label: undefined, durationMs: 3_600_000 });
    }

    await settle();
    const two = await tab();

    const other = () => {
        two.start({
            recipeId: 'r1',
            stepIndex: 5,
            stepDigest: 'e',
            label: undefined,
            origin: { kind: 'added' },
            durationMs: 60_000,
        });
    };

    return { one, other };
};
