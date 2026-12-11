// @vitest-environment jsdom
/**
 * Web render leaves of the Profile page. Every state the page owns is asserted by role and name: the loading
 * skeleton, the failed header with its retry, the ready header, a pressable row in each tone, the hint, the busy
 * state, a link row, and the display-name sheet's field, Save gate and failure.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { DisplayNameSheet } from '../DisplayNameSheet.js';
import { ProfileGroup } from '../ProfileGroup.js';
import { ProfileHeader } from '../ProfileHeader.js';
import { ProfileRow } from '../ProfileRow.js';
import { DISPLAY_NAME_MAX_LENGTH, LABEL_VALUE_MIN_ROOM } from '../model.js';
import type { DisplayNameSheetProps, ProfileRowProps } from '../props.js';

afterEach(cleanup);

const noop = () => undefined;

describe('ProfileHeader (web)', () => {
    it('shows a busy skeleton while the profile loads, with no error', () => {
        render(<ProfileHeader read={{ status: 'loading' }} initials="" onRetry={noop} />);

        expect(screen.getByRole('status', { name: 'Loading your profile' })).toBeTruthy();
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('shows the avatar and the display name once ready, with the initials decorative', () => {
        render(
            <ProfileHeader
                read={{ status: 'ready', displayName: 'Eliza Moreno', email: 'eliza@example.com', username: null }}
                initials="EM"
                onRetry={noop}
            />,
        );

        expect(screen.getByText('Eliza Moreno')).toBeTruthy();
        // S2: facts the page does not let you edit show once, in the Account group, never also in the header.
        expect(screen.queryByText('eliza@example.com')).toBeNull();
        expect(screen.getByText('EM').getAttribute('aria-hidden')).toBe('true');
    });

    // S2 (owner, 2026-10-27): the header is the avatar and the display name. The read-only username and email show once,
    // in the Account group (`ProfileAccountGroup`), so a cook sees each fact one time.
    it('shows neither the username nor the email in the header', () => {
        render(
            <ProfileHeader
                read={{ status: 'ready', displayName: 'Eliza Moreno', email: 'eliza@example.com', username: 'braise' }}
                initials="EM"
                onRetry={noop}
            />,
        );

        expect(screen.getByText('Eliza Moreno')).toBeTruthy();
        expect(screen.queryByText('@braise')).toBeNull();
        expect(screen.queryByText('eliza@example.com')).toBeNull();
    });

    // T8 (owner, 2026-10-29): with no display name, the header shows the @username next to the avatar.
    it('shows the @username when the cook has no display name', () => {
        render(
            <ProfileHeader
                read={{ status: 'ready', displayName: '', email: 'a@b.co', username: 'braise' }}
                initials=""
                onRetry={noop}
            />,
        );

        expect(screen.getByText('@braise')).toBeTruthy();
        expect(screen.queryByText('a@b.co')).toBeNull();
    });

    it('shows no text at all for a cook with no name yet — the page never invents one', () => {
        render(
            <ProfileHeader
                read={{ status: 'ready', displayName: '', email: 'a@b.co', username: null }}
                initials=""
                onRetry={noop}
            />,
        );

        expect(screen.queryByText('a@b.co')).toBeNull();
        expect(screen.queryByText('Add your name')).toBeNull();
    });

    it('reports a failed read with a Try again control that retries', async () => {
        const onRetry = vi.fn();

        render(<ProfileHeader read={{ status: 'failed' }} initials="" onRetry={onRetry} />);

        expect(screen.getByRole('alert').textContent).toContain('We couldn’t load your profile.');

        await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

        expect(onRetry).toHaveBeenCalledOnce();
    });
});

describe('ProfileRow (web)', () => {
    const row = (overrides: Partial<ProfileRowProps> = {}): ProfileRowProps => ({
        label: 'Display name',
        tone: 'ink',
        chevron: true,
        onPress: noop,
        ...overrides,
    });

    it('is a button named for its label, whose value is part of what is announced', async () => {
        const onPress = vi.fn();

        render(<ProfileRow {...row({ value: 'Eliza', onPress })} />);

        const button = screen.getByRole('button', { name: /Display name/ });

        expect(button.textContent).toContain('Eliza');

        await userEvent.click(button);

        expect(onPress).toHaveBeenCalledOnce();
    });

    it('renders the danger tone as text, with its consequence hint inside the same control', () => {
        render(
            <ProfileRow {...row({ label: 'Close account', hint: 'Signs you out.', tone: 'danger', chevron: true })} />,
        );

        const button = screen.getByRole('button', { name: /Close account/ });

        expect(button.className).toContain('text-danger-text');
        expect(button.textContent).toContain('Signs you out.');
    });

    it('is named by its label alone and described by its value and hint', () => {
        render(<ProfileRow {...row({ label: 'Close account', value: 'v', hint: 'Signs you out.', tone: 'danger' })} />);

        const button = screen.getByRole('button', { name: 'Close account' });

        const described = (button.getAttribute('aria-describedby') ?? '').split(' ');

        expect(described.map((id) => document.getElementById(id)?.textContent)).toEqual(['v', 'Signs you out.']);
    });

    it('keeps the sign-out style ordinary ink, never red', () => {
        render(<ProfileRow {...row({ label: 'Sign out', chevron: false })} />);

        expect(screen.getByRole('button', { name: 'Sign out' }).className).not.toContain('danger');
    });

    it('is at least 56 px tall', () => {
        render(<ProfileRow {...row()} />);

        expect(screen.getByRole('button').className).toContain('min-h-14');
    });

    it('cannot be pressed again while busy, and says so', async () => {
        const onPress = vi.fn();

        render(<ProfileRow {...row({ busy: true, onPress })} />);

        const button = screen.getByRole('button');

        expect(button.getAttribute('aria-busy')).toBe('true');
        expect(button.getAttribute('aria-disabled')).toBe('true');

        await userEvent.click(button);

        expect(onPress).not.toHaveBeenCalled();
    });

    // `inert` is a FACT ("this action is done"), not "in flight": it ignores presses and says disabled, but it stays
    // focusable (SC 2.4.3), carries no busy semantics, and is not dimmed (`buildSpec.md` §9.1).
    it('cannot be pressed when inert, stays focusable, and does not claim to be busy or dimmed', async () => {
        const onPress = vi.fn();

        render(<ProfileRow {...row({ inert: true, onPress })} />);

        const button = screen.getByRole('button');

        expect(button.getAttribute('aria-disabled')).toBe('true');
        expect(button.hasAttribute('disabled')).toBe(false);
        expect(button.hasAttribute('aria-busy')).toBe(false);
        expect(button.className).not.toContain('opacity');

        button.focus();
        expect(document.activeElement).toBe(button);

        await userEvent.click(button);

        expect(onPress).not.toHaveBeenCalled();
    });

    it('is a link when it has a destination, and a plain click goes to onPress', async () => {
        const onPress = vi.fn();

        render(<ProfileRow {...row({ label: 'Food data sources', href: '/en-US/legal/sources', onPress })} />);

        const link = screen.getByRole('link', { name: /Food data sources/ });

        expect(link.getAttribute('href')).toBe('/en-US/legal/sources');

        await userEvent.click(link);

        expect(onPress).toHaveBeenCalledOnce();
    });
});

// Designer ruling 2026-11-01 (`nativeBoards/designAnswers.md`): ProfileRow ("Display name") stacks by the same room as a
// fact row, its label never breaks inside a word, and its value wraps and never truncates. Its label and value draw
// through `LabelValuePair`, whose suite pins the container-query classes.
describe('ProfileRow (web) — label and value', () => {
    const below = `@max-[${String(LABEL_VALUE_MIN_ROOM / 16)}rem]/rows:`;

    it('wraps the value and never truncates it', () => {
        render(<ProfileRow label="Display name" value="Eliza" tone="ink" chevron onPress={noop} />);
        const classes = screen.getByText('Eliza').className.split(' ');

        expect(classes).toContain('[overflow-wrap:anywhere]');
        expect(classes.filter((name) => /^(truncate|line-clamp-|max-w-)/u.test(name))).toEqual([]);
    });

    it('stacks the value under its label below 17.5 rem of room, the chevron still at the row’s end', () => {
        render(<ProfileRow label="Display name" value="Eliza" tone="ink" chevron onPress={noop} />);
        const button = screen.getByRole('button', { name: 'Display name' });
        const pair = screen.getByText('Eliza').parentElement as HTMLElement;

        expect(pair.className.split(' ')).toContain(`${below}flex-col`);
        expect(pair.parentElement).toBe(button);
        expect(button.lastElementChild).not.toBe(pair);
    });

    it('lets the label block keep its longest word beside a value: it does not set a zero minimum width', () => {
        render(<ProfileRow label="Display name" value="Eliza" tone="ink" chevron onPress={noop} />);
        const pair = screen.getByText('Eliza').parentElement as HTMLElement;
        const labelBlock = pair.firstElementChild as HTMLElement;

        expect(labelBlock.textContent).toBe('Display name');
        expect(labelBlock.className.split(' ')).not.toContain('min-w-0');
    });
});

describe('ProfileGroup (web)', () => {
    it('names a group by its H2 heading', () => {
        render(
            <ProfileGroup heading="Preferences">
                <ProfileRow label="Email" tone="ink" chevron={false} onPress={() => undefined} />
            </ProfileGroup>,
        );

        expect(screen.getByRole('region', { name: 'Preferences' })).toBeTruthy();
        expect(screen.getByRole('heading', { level: 2, name: 'Preferences' })).toBeTruthy();
    });

    it('names a group with no visible heading by its label', () => {
        render(
            <ProfileGroup label="Account">
                <ProfileRow label="Email" tone="ink" chevron={false} onPress={() => undefined} />
            </ProfileGroup>,
        );

        expect(screen.getByRole('region', { name: 'Account' })).toBeTruthy();
        expect(screen.queryByRole('heading')).toBeNull();
    });
});

// Designer ruling 2026-11-01 (`nativeBoards/designAnswers.md`): a label-and-value row stacks by the room its column
// has, as a container query. The group's card is that column, so it is the `rows` container every row queries.
describe('ProfileGroup (web) — the rows container', () => {
    it('makes its card the rows container, so a row measures the column it sits in', () => {
        render(
            <ProfileGroup label="Account">
                <ProfileRow label="Email" tone="ink" chevron={false} onPress={() => undefined} />
            </ProfileGroup>,
        );
        const card = screen.getByRole('button', { name: 'Email' }).parentElement as HTMLElement;

        // Assembled, not spelled: Tailwind scans this package's files as text too, and a literal here would generate the
        // container whatever the card says, so `tailwindTheme.integration.test.ts` could no longer catch its absence.
        expect(card.className.split(' ')).toContain('@container/'.concat('rows'));
    });
});

describe('DisplayNameSheet (web)', () => {
    const sheet = (overrides: Partial<DisplayNameSheetProps> = {}): DisplayNameSheetProps => ({
        open: true,
        onOpenChange: noop,
        draft: 'Eliza',
        onDraftChange: noop,
        canSave: true,
        saving: false,
        failed: false,
        onSave: noop,
        ...overrides,
    });

    // `evaluateFinal.md` §4: the field repeated the sheet's title as its label. It is "Display name", with a hint.
    it('labels the field “Display name” and says where the name shows', () => {
        render(<DisplayNameSheet {...sheet()} />);

        expect(screen.getByText('Shown next to your username on recipes you publish.')).toBeTruthy();
        expect(screen.getAllByText('Display name').length).toBeGreaterThan(0);
    });

    it('is a dialog titled “What should we call you?” holding one labelled field with the draft', () => {
        render(<DisplayNameSheet {...sheet()} />);

        expect(screen.getByRole('dialog', { name: 'What should we call you?' })).toBeTruthy();
        expect((screen.getByRole('textbox', { name: 'Display name' }) as HTMLInputElement).value).toBe('Eliza');
    });

    it('renders nothing while closed', () => {
        render(<DisplayNameSheet {...sheet({ open: false })} />);

        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('reports each edit and saves only when Save is pressed', async () => {
        const onDraftChange = vi.fn();
        const onSave = vi.fn();

        render(<DisplayNameSheet {...sheet({ draft: '', onDraftChange, onSave })} />);

        await userEvent.type(screen.getByRole('textbox'), 'E');

        expect(onDraftChange).toHaveBeenCalledWith('E');
        expect(onSave).not.toHaveBeenCalled();

        await userEvent.click(screen.getByRole('button', { name: 'Save' }));

        expect(onSave).toHaveBeenCalledOnce();
    });

    it('submits on Enter, so the keyboard reaches Save too', async () => {
        const onSave = vi.fn();

        render(<DisplayNameSheet {...sheet({ onSave })} />);

        await userEvent.type(screen.getByRole('textbox'), '{Enter}');

        expect(onSave).toHaveBeenCalledOnce();
    });

    it('disables Save while the name cannot be saved, and never fires it', async () => {
        const onSave = vi.fn();

        render(<DisplayNameSheet {...sheet({ canSave: false, onSave })} />);

        await userEvent.click(screen.getByRole('button', { name: 'Save' }));

        expect(onSave).not.toHaveBeenCalled();
    });

    it('does not submit from the keyboard while Save is disabled', async () => {
        const onSave = vi.fn();

        render(<DisplayNameSheet {...sheet({ canSave: false, onSave })} />);

        await userEvent.type(screen.getByRole('textbox'), '{Enter}');

        expect(onSave).not.toHaveBeenCalled();
    });

    it('shows Saving… and cannot be pressed again while the save is in flight', async () => {
        const onSave = vi.fn();

        render(<DisplayNameSheet {...sheet({ saving: true, onSave })} />);

        await userEvent.click(screen.getByRole('button', { name: /Sav/ }));

        expect(onSave).not.toHaveBeenCalled();
        expect(screen.getByRole('button', { name: /Sav/ }).getAttribute('aria-busy')).toBe('true');
    });

    it('announces a failed save and marks the field invalid', () => {
        render(<DisplayNameSheet {...sheet({ failed: true })} />);

        expect(screen.getByRole('alert').textContent).toBe('We couldn’t save your name. Try again.');
        expect(screen.getByRole('textbox').getAttribute('aria-invalid')).toBe('true');
    });

    it('closes through onOpenChange(false)', async () => {
        const onOpenChange = vi.fn();

        render(<DisplayNameSheet {...sheet({ onOpenChange })} />);

        await userEvent.click(screen.getByRole('button', { name: 'Close' }));

        expect(onOpenChange).toHaveBeenCalledWith(false);
    });
});

/**
 * The field stops a name at the identity service's limit. Without it a long name was typed in full and Save went
 * quietly disabled, with nothing saying why.
 */
describe('DisplayNameSheet (web) — the length limit', () => {
    it('stops the field at the display name’s limit', () => {
        render(
            <DisplayNameSheet
                open
                onOpenChange={noop}
                draft=""
                onDraftChange={noop}
                canSave={false}
                saving={false}
                failed={false}
                onSave={noop}
            />,
        );

        expect(screen.getByRole('textbox', { name: 'Display name' }).getAttribute('maxlength')).toBe(
            String(DISPLAY_NAME_MAX_LENGTH),
        );
    });
});

/**
 * W-26: the field stops at the limit with a hard `maxLength`, so a paste past it was cut silently. A counter in the
 * `caption` role appears from 80 characters; it is not a live region itself (it would speak on every keystroke), and a
 * separate polite status says so once, when the limit is reached.
 */
describe('DisplayNameSheet (web) — the length counter (W-26)', () => {
    const withDraft = (draft: string) => (
        <DisplayNameSheet
            open
            onOpenChange={noop}
            draft={draft}
            onDraftChange={noop}
            canSave
            saving={false}
            failed={false}
            onSave={noop}
        />
    );
    const counter = (text: string) => screen.queryByText(text);

    it('shows no counter below 80 characters', () => {
        render(withDraft('x'.repeat(79)));

        expect(screen.queryByText(/\d+\/100/)).toBeNull();
    });

    it('shows “{n}/100” in the caption role from 80 characters', () => {
        render(withDraft('x'.repeat(85)));

        const shown = counter('85/100');
        expect(shown).toBeTruthy();
        expect(shown?.className).toContain('text-caption');
        expect(shown?.className).toContain('text-ink-muted');
    });

    it('describes the field by the counter, so a screen reader hears it on focus', () => {
        render(withDraft('x'.repeat(85)));

        const described = screen.getByRole('textbox', { name: 'Display name' }).getAttribute('aria-describedby') ?? '';

        expect(described.split(' ').map((id) => document.getElementById(id)?.textContent)).toContain('85/100');
    });

    it('does not announce while the cook is under the limit', () => {
        render(withDraft('x'.repeat(99)));

        expect(screen.getByRole('status').textContent).toBe('');
    });

    it('turns the counter danger and announces the limit politely when it is reached', () => {
        render(withDraft('x'.repeat(DISPLAY_NAME_MAX_LENGTH)));

        expect(counter('100/100')?.className).toContain('text-danger-text');
        expect(screen.getByRole('status').textContent).toBe('That is the longest name we can take.');
    });

    it('keeps the polite status mounted before the limit, so the browser speaks the change', () => {
        const { rerender } = render(withDraft('x'.repeat(99)));
        const region = screen.getByRole('status');

        rerender(withDraft('x'.repeat(DISPLAY_NAME_MAX_LENGTH)));

        expect(screen.getByRole('status')).toBe(region);
        expect(region.textContent).toBe('That is the longest name we can take.');
    });
});
