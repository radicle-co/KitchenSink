import { describe, expect, it } from 'vitest';

import {
    END,
    ID,
    START,
    away,
    endAndReturn,
    endedAway,
    ringing,
    running,
    settled,
    setup,
} from '../__fixtures__/makeAlertWorld.js';

describe('createTimerAlerts: one end, one signal', () => {
    it('is silent for an end while away: tells the record, keeps the alert until in front, then dismisses', async () => {
        const world = await away();

        world.at(END);
        world.end();

        // In the same turn as the end, before the record writes `ringing`.
        expect(world.session.alerted).toHaveBeenCalledWith(ID, 1);

        world.record(endedAway);
        await settled();

        expect(world.fake.pending.has(ID)).toBe(true);
        expect(world.session.alertMissed).not.toHaveBeenCalled();

        world.fake.fire(ID, false);
        world.at(END + 180_000);
        world.to('active');
        await settled();

        expect(world.fake.shown).toEqual([]);
        expect(world.session.alertMissed).not.toHaveBeenCalled();
    });

    it.each([
        { why: '0.5 s after leaving', leftAt: END - 500, returnAt: END + 180_000 },
        { why: '0.5 s before the return', leftAt: START + 10_000, returnAt: END + 500 },
    ])('rings for an end $why, also when the store hears the return first', async ({ leftAt, returnAt }) => {
        const world = setup();

        await settled();
        world.at(leftAt);
        world.to('background');
        world.at(returnAt);
        // The store rings before this module has heard the return.
        world.to('inactive');
        world.end();

        expect(world.session.alerted).not.toHaveBeenCalled();
    });

    it('rings when no alert was set: no permission', async () => {
        const world = await away({ permission: 'off' });

        await endAndReturn(world);

        expect(world.fake.calls).not.toContain('set');
        expect(world.session.alerted).not.toHaveBeenCalled();
    });

    it('rings for an end in front', async () => {
        const world = setup();

        await settled();
        world.at(END);
        world.end();
        world.fake.fire(ID, true);
        world.record(ringing);
        await settled();

        expect(world.session.alerted).not.toHaveBeenCalled();
        expect(world.session.alertMissed).not.toHaveBeenCalled();
    });

    it.each([
        { why: 'the alert is still pending', break: () => undefined },
        { why: 'the list cannot be read', break: (w: Awaited<ReturnType<typeof away>>) => w.fake.failing.add('list') },
    ])('rings at the return when $why, and cancels the alert', async (row) => {
        const world = await away();

        row.break(world);
        await endAndReturn(world);

        expect(world.session.alertMissed).toHaveBeenCalledExactlyOnceWith(ID, 1);
        expect(world.fake.calls).toContain('cancel');
    });

    it.each([
        {
            why: 'alerts were turned off',
            break: (w: Awaited<ReturnType<typeof away>>) => {
                w.fake.permit('off');
            },
        },
        {
            why: 'the permission cannot be read',
            break: (w: Awaited<ReturnType<typeof away>>) => w.fake.failing.add('permission'),
        },
    ])('rings at the return when $why and the list no longer names the alert', async (row) => {
        const world = await away();

        world.fake.pending.delete(ID);
        row.break(world);
        await endAndReturn(world);

        expect(world.session.alertMissed).toHaveBeenCalledExactlyOnceWith(ID, 1);
    });

    it.each(['before the mark', 'between the mark and the list', 'after the check'] as const)(
        'rings once when the alert is received in front, reported %s',
        async (when) => {
            const world = await away();
            const release = when === 'between the mark and the list' ? world.fake.hold('list') : undefined;

            world.at(END + 180_000);

            if (when === 'before the mark') {
                world.to('active');
                world.fake.fire(ID, true);
                world.to('background');
            }

            world.at(END);
            world.end();
            world.record(ringing);
            world.at(END + 180_000);
            world.to('active');

            if (when === 'between the mark and the list') {
                world.fake.fire(ID, true);
                release?.();
            }

            if (when === 'after the check') {
                const alert = world.fake.pending.get(ID);

                world.fake.pending.delete(ID);
                await settled();

                if (alert !== undefined) {
                    world.fake.pending.set(ID, alert);
                }

                world.fake.fire(ID, true);
            }

            await settled();

            expect(world.session.alertMissed).toHaveBeenCalledExactlyOnceWith(ID, 1);
        },
    );

    it.each(['answers', 'fails'])('leaves the next run alone when "+ 5 min" comes before the list %s', async (how) => {
        const world = await away();
        const release = world.fake.hold('list');

        world.at(END);
        world.end();
        world.record(ringing);
        world.at(END + 180_000);
        world.to('active');
        world.fake.pending.set(ID, { id: ID, run: 2, endsAt: END + 480_000, title: 't', body: 'b' });
        world.record(running(END + 480_000, 2));

        if (how === 'fails') {
            world.fake.failing.add('list');
        }

        release();
        await settled();

        expect(world.fake.calls).not.toContain('cancel');
        expect(world.session.alertMissed).not.toHaveBeenCalled();
        expect(world.fake.pending.get(ID)?.run).toBe(2);
    });

    it.each(['before the end is heard', 'after the end is heard'] as const)(
        'is silent after a tap that comes %s, also 0.5 s after leaving',
        async (when) => {
            const world = setup();

            await settled();
            world.at(END - 500);
            world.to('background');
            world.at(END + 1000);
            world.to('active');

            if (when === 'before the end is heard') {
                world.alerts.tapped(ID, 1);
                world.end();
            } else {
                world.end();
                world.alerts.tapped(ID, 1);
            }

            world.record(endedAway);
            await settled();

            expect(world.session.alerted).toHaveBeenCalledWith(ID, 1);
            expect(world.session.alertMissed).not.toHaveBeenCalled();
        },
    );

    it.each(['before', 'after'])(
        'counts a tap %s the end as arrival, also with the alert still listed',
        async (when) => {
            const world = await away();

            world.at(END);

            if (when === 'before') {
                world.alerts.tapped(ID, 1);
                world.end();
            } else {
                world.end();
                world.alerts.tapped(ID, 1);
            }

            world.record(endedAway);
            world.at(END + 180_000);
            world.to('active');
            await settled();

            expect(world.session.alertMissed).not.toHaveBeenCalled();
        },
    );

    it('stays silent for a timer this process did not mark', async () => {
        const world = await away({ timers: [endedAway] });

        world.to('active');
        await settled();

        expect(world.session.alertMissed).not.toHaveBeenCalled();
    });

    it('remembers what it set when the tree is built again while away', async () => {
        const world = await away();

        world.unmount();
        const next = world.mount();

        world.at(END);
        next.end();

        expect(next.session.alerted).toHaveBeenCalledWith(ID, 1);
    });

    it('leaves a timer that rang in front alone after away and back', async () => {
        const world = setup();

        await settled();
        world.at(END);
        world.end();
        world.record(ringing);
        await settled();
        world.to('background');
        world.at(END + 60_000);
        world.to('active');
        await settled();

        expect(world.session.alerted).not.toHaveBeenCalled();
        expect(world.session.alertMissed).not.toHaveBeenCalled();
    });

    it('cancels at a cold start the pending alert of a timer that ended away, and stays silent', async () => {
        const world = setup({ loaded: false });

        world.fake.pending.set(ID, { id: ID, run: 1, endsAt: END, title: 't', body: 'b' });
        world.at(END + 60_000);
        world.record(endedAway);
        await settled();

        expect(world.fake.pending.size).toBe(0);
        expect(world.session.alertMissed).not.toHaveBeenCalled();
    });

    it('does not let a tap with an older run take the check of the newer one', async () => {
        const world = await away({ timers: [running(END, 2)] });

        world.at(END);
        world.end(2);
        world.alerts.tapped(ID, 1);
        world.record({ ...ringing, run: 2 });
        world.at(END + 180_000);
        world.to('active');
        await settled();

        expect(world.session.alertMissed).toHaveBeenCalledExactlyOnceWith(ID, 2);
    });

    it('tells the next tree about an alert that did not arrive while no tree was connected', async () => {
        const world = await away();
        const release = world.fake.hold('list');

        world.at(END);
        world.end();
        world.record(ringing);
        world.at(END + 180_000);
        world.to('active');
        await settled();
        world.unmount();
        release();
        await settled();

        const next = world.mount();

        await settled();

        expect(world.session.alertMissed).not.toHaveBeenCalled();
        expect(next.session.alertMissed).toHaveBeenCalledExactlyOnceWith(ID, 1);
    });
});
