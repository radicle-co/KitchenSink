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

    it("puts the title of the timer's own recipe into the alert", async () => {
        const world = setup({ timers: [] });

        world.session.recipeOf.mockImplementation((id) =>
            id === 'recipe-1' ? { title: 'Roast chicken', steps: [] } : undefined,
        );
        world.record(running());
        await settled();

        expect(world.fake.pending.get(ID)?.body).toContain('Roast chicken');
    });

    it('does nothing while the record loads, so a start cancels nothing', async () => {
        const world = setup({ loaded: false });
        const listed = { id: ID, run: 1, endsAt: END, title: 't', body: 'b' };

        world.fake.pending.set(ID, listed);
        await settled();

        expect(world.fake.calls.filter((call) => ['list', 'set', 'cancel'].includes(call))).toEqual([]);
        expect(world.fake.pending.get(ID)).toBe(listed);

        world.record(running());
        await settled();

        expect(world.fake.calls).not.toContain('cancel');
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

    it('leaves the shown alerts on the phone when a run happens while away', async () => {
        const world = await away();

        world.fake.calls.length = 0;
        world.record(running(END + 3000));
        await settled();

        expect(world.fake.calls).toContain('set');
        expect(world.fake.calls).not.toContain('dismissAll');
    });

    it('takes a list that was asked while away as one from away, also when the cook is back by then', async () => {
        const world = await away();
        const release = world.fake.hold('list');

        world.fake.calls.length = 0;
        world.record(running(END + 3000));
        await settled();
        world.to('active');
        release();
        await settled();

        // Two runs: only the one whose list was asked in front may clear the shown alerts.
        expect(world.fake.calls.filter((call) => call === 'list')).toHaveLength(2);
        expect(world.fake.calls.filter((call) => call === 'dismissAll')).toHaveLength(1);
    });

    it('tries again to remove everything when that failed at the sign-out', async () => {
        const world = setup();

        await settled();
        world.fake.failing.add('removeAll');
        world.tell({ status: 'signedOut' });
        await settled();
        world.fake.failing.delete('removeAll');
        world.to('active');
        await settled();

        expect(world.fake.calls.filter((call) => call === 'removeAll')).toHaveLength(2);
        expect(world.fake.pending.size).toBe(0);
    });

    it('cancels the alert of a paused timer also when the list fails', async () => {
        const world = setup();

        await settled();
        world.fake.failing.add('list');
        world.record(paused);
        await settled();

        expect(world.fake.pending.size).toBe(0);
    });

    it('keeps the session of a second tree when the first lets go after it connected', async () => {
        const world = await away();
        const second = world.mount();

        world.unmount();
        await settled();
        world.at(END);
        world.end();

        expect(world.session.alerted).not.toHaveBeenCalled();
        expect(second.session.alerted).not.toHaveBeenCalled();

        second.end();

        expect(second.session.alerted).toHaveBeenCalledWith(ID, 1);
    });

    it('keeps the alert, with no change on the phone, when cooking mode is left and the record keeps the timer', async () => {
        const { fake, record, unmount } = setup();

        await settled();
        fake.calls.length = 0;
        unmount();
        record(running());
        await settled();

        expect(fake.calls.filter((call) => call === 'set' || call === 'cancel')).toEqual([]);
        expect(fake.pending.get(ID)?.endsAt).toBe(END);
    });

    it('keeps the other alerts when the middle one of three is cancelled', async () => {
        const [second, third] = [ID.replace(/1$/u, '2'), ID.replace(/1$/u, '3')];
        const middle = { ...running(END + 1000), id: second };
        const last = { ...running(END + 2000), id: third };
        const world = setup({ timers: [running(), middle, last] });

        await settled();
        world.record(running(), last);
        await settled();

        expect([...world.fake.pending.keys()]).toEqual([ID, third]);
    });

    it('cancels at the start the alert of a timer that was paused before the app died', async () => {
        const world = setup({ loaded: false });

        world.fake.pending.set(ID, { id: ID, run: 1, endsAt: END, title: 't', body: 'b' });
        world.record(paused);
        await settled();

        expect(world.fake.pending.size).toBe(0);
    });

    it('runs once more, with the newest state, after two changes while a run waits', async () => {
        const world = setup();

        await settled();
        const release = world.fake.hold('list');

        world.record(running(END + 1000));
        await settled();
        world.fake.calls.length = 0;
        world.record(running(END + 2000));
        world.record(running(END + 3000));
        release();
        await settled();

        expect(world.fake.calls.filter((call) => call === 'list')).toHaveLength(1);
        expect(world.fake.pending.get(ID)?.endsAt).toBe(END + 3000);
    });

    it('has one alert, at the new end, after "+ 5 min" while a set has not answered', async () => {
        const world = setup({ timers: [] });
        const release = world.fake.hold('set');

        world.record(running());
        await settled();
        world.record(running(END + 300_000));
        release();
        await settled();

        expect([...world.fake.pending.values()].map(({ endsAt }) => endsAt)).toEqual([END + 300_000]);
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
        await endAndReturn(world);

        expect(world.report).toHaveBeenCalledTimes(1);
        expect(String(world.report.mock.calls[0][0])).not.toContain('library says no');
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

    it.each([
        { why: 'the permission cannot be read', end: END + 300_000, broken: 'permission' as const },
        { why: 'the new end is too near', end: START + 1900, broken: undefined },
    ])('cancels the old alert after "+ 5 min" when $why', async ({ end, broken }) => {
        const world = setup();

        await settled();

        if (broken !== undefined) {
            world.fake.failing.add(broken);
        }

        world.record(running(end));
        await settled();

        expect(world.fake.pending.size).toBe(0);
    });

    it('keeps a listed alert with the right end when setting it again fails at the first run', async () => {
        const world = setup({ loaded: false });

        world.fake.pending.set(ID, { id: ID, run: 1, endsAt: END, title: 't', body: 'b' });
        world.fake.failing.add('set');
        world.record(running());
        await settled();

        expect(world.fake.pending.size).toBe(1);
    });

    it('goes on after an error of its own, with one report', async () => {
        const world = setup({ timers: [] });

        world.session.recipeOf.mockImplementationOnce(() => {
            throw new Error('cook words');
        });
        world.record(running());
        await settled();
        world.record(running());
        await settled();

        expect(world.fake.pending.size).toBe(1);
        expect(world.report).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ code: 'run' }));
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
