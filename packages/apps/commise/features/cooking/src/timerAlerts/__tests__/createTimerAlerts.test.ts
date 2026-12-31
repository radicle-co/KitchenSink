import { describe, expect, it, vi } from 'vitest';

import { END, ID, START, away, endAndReturn, paused, running, settled, setup } from '../__fixtures__/makeAlertWorld.js';

describe('createTimerAlerts: the list follows the record', () => {
    it('sets the alert of a running timer, with words', async () => {
        const { fake } = setup();

        await settled();

        expect([...fake.pending.values()]).toEqual([
            { id: ID, run: 1, endsAt: END, title: 'Step\u00a02 timer done', body: 'Step\u00a02' },
        ]);
    });

    it('does nothing while the record loads, so a start cancels nothing', async () => {
        const { fake } = setup({ timers: [] });

        fake.pending.set(ID, { id: ID, run: 1, endsAt: END, title: 't', body: 'b' });
        await settled();

        expect(fake.calls).not.toContain('removeAll');
    });

    it.each([
        { name: 'Pause', next: [paused], ends: [] },
        { name: 'Cancel or Stop', next: [], ends: [] },
        { name: '"+ 5 min"', next: [running(END + 300_000)], ends: [END + 300_000] },
    ])('follows $name', async ({ next, ends }) => {
        const { fake, record } = setup();

        await settled();
        fake.calls.length = 0;
        record(...next);
        await settled();

        expect([...fake.pending.values()].map(({ endsAt }) => endsAt)).toEqual(ends);
        expect(fake.calls.filter((call) => call === 'cancel')).toHaveLength(ends.length === 0 ? 1 : 0);
    });

    it('sets an alert the phone already names again at the first run, with the words the phone has', async () => {
        const world = setup({ timers: [] });
        const listed = { id: ID, run: 1, endsAt: END, title: 'Roast done', body: 'Roast chicken, step 2' };

        world.fake.pending.set(ID, listed);
        world.record(running());
        await settled();

        expect(world.fake.calls.filter((call) => call === 'set')).toHaveLength(1);
        expect(world.fake.pending.get(ID)).toEqual(listed);
    });

    it('never sets an end that is past or less than 2 s ahead', async () => {
        const world = setup({ timers: [] });

        world.at(END - 1900);
        world.record(running());
        await settled();

        expect(world.fake.calls).not.toContain('set');
    });

    it('removes everything, also shown alerts, when cook A signs out, even when the list fails', async () => {
        const world = await away();

        world.fake.shown.push({ id: 'other', run: 1, endsAt: END, title: 't', body: 'b' });
        world.fake.failing.add('list');
        world.tell({ status: 'signedOut' });
        world.tell({ status: 'loading' });
        world.record();
        await settled();

        expect(world.fake.pending.size).toBe(0);
        expect(world.fake.shown).toEqual([]);
    });

    it('leaves nothing pending after a sign-out while a set has not answered', async () => {
        const world = setup({ timers: [] });
        const release = world.fake.hold('set');

        world.record(running());
        await settled();
        world.tell({ status: 'signedOut' });
        await settled();
        release();
        await settled();

        expect(world.fake.pending.size).toBe(0);
    });

    it('leaves nothing pending after Pause while a set has not answered', async () => {
        const world = setup({ timers: [] });
        const release = world.fake.hold('set');

        world.record(running());
        await settled();
        world.record(paused);
        release();
        await settled();

        expect(world.fake.pending.size).toBe(0);
    });
});

describe('createTimerAlerts: failures', () => {
    it('reports a failed set once, with a code only, and the end rings', async () => {
        const world = setup({ timers: [] });

        world.fake.failing.add('set');
        world.record(running());
        await settled();
        world.record(running());
        await settled();
        world.at(START + 10_000);
        world.to('background');
        await endAndReturn(world as Awaited<ReturnType<typeof away>>);

        expect(world.report).toHaveBeenCalledTimes(1);
        expect(String(world.report.mock.calls[0]?.[0])).not.toContain('library says no');
        expect(world.session.alerted).not.toHaveBeenCalled();
    });

    it('cancels the old alert when a replace fails', async () => {
        const world = setup();

        await settled();
        world.fake.failing.add('set');
        world.record(running(END + 300_000));
        await settled();

        expect(world.fake.pending.size).toBe(0);
    });

    it('cancels at the next run what a failed cancel left', async () => {
        const world = setup();

        await settled();
        world.fake.failing.add('cancel');
        world.record(paused);
        await settled();
        world.fake.failing.delete('cancel');
        world.record(paused);
        await settled();

        expect(world.report).toHaveBeenCalledTimes(1);
        expect(world.fake.pending.size).toBe(0);
    });
});

describe('createTimerAlerts: the row in Profile', () => {
    it('asks a phone that was never asked, then shows on and sets the running timers', async () => {
        const world = setup({ permission: 'neverAsked' });

        await settled();
        await world.alerts.press();
        await settled();

        expect(world.fake.calls).toContain('ask');
        expect(world.fake.calls).not.toContain('openSettings');
        expect(world.alerts.getSnapshot()).toBe('on');
        expect(world.fake.pending.size).toBe(1);
    });

    it('opens the settings otherwise, and is right again at the return', async () => {
        const world = setup({ permission: 'off' });
        const listener = vi.fn();

        world.alerts.subscribe(listener);
        await settled();
        await world.alerts.press();
        world.to('background');
        world.fake.permit('on');
        world.to('active');
        await settled();

        expect(world.fake.calls).toContain('openSettings');
        expect(world.alerts.getSnapshot()).toBe('on');
        expect(listener).toHaveBeenCalled();
        expect(world.fake.pending.size).toBe(1);
    });
});
