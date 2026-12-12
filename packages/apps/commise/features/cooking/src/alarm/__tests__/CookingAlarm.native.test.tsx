/**
 * The phone alarm dialog (rendered through react-native-web). Mutation lens: a dismiss that closes it (Android Back, the
 * VoiceOver escape), a missing `onShow`, a name that leaves out the headline or the overline, and a button wired to the
 * wrong command each fail a row here.
 */
import { cleanup, fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { render } from '@commise/ui/testing/tamagui';

import { CookingAlarm } from '../CookingAlarm.native.js';
import type { CookingAlarmProps } from '../cookingAlarmProps.js';

afterEach(cleanup);

const props = (over: Partial<CookingAlarmProps> = {}): CookingAlarmProps => ({
    overline: 'Pasta timer · rang just now',
    headline: '25 min timer done',
    body: 'Step 2: Roast 25 minutes.',
    rangeNote: undefined,
    notYet: 'Not yet? Add time. The oven sets the pace.',
    stopLabel: 'Stop alarm',
    add5Label: '+ 5 min',
    add10Label: '+ 10 min',
    onStop: vi.fn(),
    onAddFive: vi.fn(),
    onAddTen: vi.fn(),
    onShown: vi.fn(),
    onFocusLost: vi.fn(),
    ...over,
});

describe('CookingAlarm (native)', () => {
    it('is one labelled surface named by its headline then its overline, with its words inside', () => {
        render(<CookingAlarm {...props({ rangeNote: 'The recipe says 20 min to 25 min. Check it now.' })} />);

        expect(screen.getByLabelText('25 min timer done. Pasta timer · rang just now')).toBeTruthy();
        expect(screen.getByText('Step 2: Roast 25 minutes.')).toBeTruthy();
        expect(screen.getByText('The recipe says 20 min to 25 min. Check it now.')).toBeTruthy();
        expect(screen.getByText('Not yet? Add time. The oven sets the pace.')).toBeTruthy();
    });

    it('leaves out the body and the range note when there are none', () => {
        render(<CookingAlarm {...props({ body: undefined })} />);

        expect(screen.queryByText(/Step/u)).toBeNull();
        expect(screen.queryByText(/Check it now/u)).toBeNull();
    });

    it('tells its host when it is shown', () => {
        const onShown = vi.fn();

        render(<CookingAlarm {...props({ onShown })} />);

        expect(onShown).toHaveBeenCalledTimes(1);
    });

    it('does nothing for a dismiss: Android Back and the VoiceOver escape leave the alarm open', async () => {
        const user = userEvent.setup();
        const onStop = vi.fn();

        render(<CookingAlarm {...props({ onStop })} />);

        // react-native-web wires Escape only after the entrance animation ends (as the sheet's own test does).
        fireEvent.animationEnd(document.body.lastElementChild?.firstElementChild as Element);
        await user.keyboard('{Escape}');

        expect(onStop).not.toHaveBeenCalled();
        expect(screen.getByText('25 min timer done')).toBeTruthy();
    });

    it('sends each button to its own command', async () => {
        const user = userEvent.setup();
        const onStop = vi.fn();
        const onAddFive = vi.fn();
        const onAddTen = vi.fn();

        render(<CookingAlarm {...props({ onStop, onAddFive, onAddTen })} />);
        await user.click(screen.getByRole('button', { name: 'Stop alarm' }));
        await user.click(screen.getByRole('button', { name: '+ 5 min' }));
        await user.click(screen.getByRole('button', { name: '+ 10 min' }));

        expect(onStop).toHaveBeenCalledTimes(1);
        expect(onAddFive).toHaveBeenCalledTimes(1);
        expect(onAddTen).toHaveBeenCalledTimes(1);
    });

    it('tells its host once, with its latest callback, when it has gone; not while it stays up', () => {
        const first = vi.fn();
        const latest = vi.fn();
        const view = render(<CookingAlarm {...props({ onFocusLost: first })} />);

        view.rerender(<CookingAlarm {...props({ onFocusLost: latest, headline: 'The next timer is done' })} />);

        expect(first).not.toHaveBeenCalled();
        expect(latest).not.toHaveBeenCalled();

        view.unmount();

        expect(first).not.toHaveBeenCalled();
        expect(latest).toHaveBeenCalledTimes(1);
    });
});
