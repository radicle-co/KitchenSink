/** CL-651 on the web: a row never cuts a word or breaks one unmarked, and gives up its hanging indent when its column is narrow. */
import { checkBoxSideAt } from '@commise/ui/check-box-glyph';
import { HANGING_INDENT_MIN_EM } from '@commise/ui/line-fit';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { LINE_GAP, WEB_LINE_GUTTER } from '../cookingLayout.js';
import { CookingLineRow } from '../CookingLineRow.js';
import { CookingStep } from '../CookingStep.js';
import type { CookingLineView } from '../cookingViewProps.js';

/** The row's `px-2`, both sides, in px. */
const ROW_PADDING_PX = 2 * WEB_LINE_GUTTER.px;

/** What a hanging row's words lose to the padding, the box and the gap, in rem. */
const lostRem = (role: 'readingLarge' | 'readingBody'): string =>
    String((ROW_PADDING_PX + checkBoxSideAt(role, 1) + LINE_GAP.px) / 16);

const LINE = 'Add Worcestershire.';

const lineOf = (text: string): CookingLineView => ({ key: '0', text, checked: false, onToggle: vi.fn() });

const textOf = (checkbox: HTMLElement): HTMLElement => {
    const text = checkbox.lastElementChild;

    if (!(text instanceof HTMLElement)) {
        throw new Error('The row draws no text.');
    }

    return text;
};

describe('CookingLineRow at large text', () => {
    it('is named by the line itself, though the drawn word carries soft hyphens', () => {
        render(<CookingLineRow line={lineOf(LINE)} emphasis="focus" />);

        const row = screen.getByRole('checkbox', { name: LINE });

        expect(textOf(row).textContent).toContain('\u00ad');
        expect(textOf(row).textContent.replaceAll('\u00ad', '')).toBe(LINE);
    });

    // P76: the break points of an amount are drawn text only, so the name is the line as stored.
    it('names an amount by the line itself, though the drawn word carries break points', () => {
        const amount = 'Bake at 350-375°F/175-190°C.';

        render(<CookingLineRow line={lineOf(amount)} emphasis="other" />);

        const row = screen.getByRole('checkbox', { name: amount });

        expect(textOf(row).textContent).toContain('\u200b');
        expect(textOf(row).textContent).not.toContain('\u00ad');
        expect(row.getAttribute('aria-label')).not.toMatch(/[\u00ad\u200b]/u);
    });

    it.each([
        ['focus', 'text-reading-large', 'readingLarge'],
        ['other', 'text-reading-body', 'readingBody'],
    ] as const)('keeps the %s hanging indent only from an 8 em column, read on the unstepped size', (...args) => {
        const [emphasis, size, role] = args;
        const query = `@min-[calc(${String(HANGING_INDENT_MIN_EM)}em_+_${lostRem(role)}rem)]:flex`;
        render(<CookingLineRow line={lineOf(LINE)} emphasis={emphasis} />);

        const row = screen.getByRole('checkbox');

        expect(row.parentElement?.className).toContain('[container-type:inline-size]');
        expect(row.parentElement?.className).toContain(size);
        expect(row.className).toContain(query);
        expect(row.className).toContain('[&>:first-child]:float-start');
    });

    it('steps only the focus line down, by the width inside the row padding', () => {
        const { unmount } = render(<CookingLineRow line={lineOf(LINE)} emphasis="focus" />);

        expect(textOf(screen.getByRole('checkbox')).style.fontSize).toContain('100cqi - var(--cooking-inset) - 13.2');
        unmount();

        render(<CookingLineRow line={lineOf(LINE)} emphasis="other" />);

        expect(textOf(screen.getByRole('checkbox')).style.fontSize).toBe('');
    });
});

// A width estimate can be short (text above 200%, the fallback font). An unmarked break is then better than lost text.
describe('the last resort when a word is wider than estimated', () => {
    it.each(['focus', 'other'] as const)('breaks it on the %s row', (emphasis) => {
        render(<CookingLineRow line={lineOf(LINE)} emphasis={emphasis} />);

        expect(textOf(screen.getByRole('checkbox')).className).toContain('break-words');
    });

    it('breaks it on the Up next lead and rest', () => {
        render(
            <CookingStep
                label="Step 2 of 6"
                track={{ total: 6, position: 2 }}
                then={[]}
                upNext={{ overline: 'Up next · step 3', lead: LINE, rest: ['Stir.'] }}
            />,
        );

        const block = screen.getByText('Up next · step 3').parentElement as HTMLElement;

        expect([...block.querySelectorAll('p')].slice(1).map((line) => line.classList.contains('break-words'))).toEqual(
            [true, true],
        );
    });
});

describe('the widest word the web leaves whole', () => {
    // R2.7: a word wider than 8 em moves the row's hanging threshold, so the box never hangs beside a broken word.
    it('asks its query container for the widest word, and only then', () => {
        const { unmount, container } = render(<CookingLineRow line={lineOf('Kirschwasserbrandy')} emphasis="other" />);

        expect(container.firstElementChild?.getAttribute('style')).toContain('font-size');
        unmount();

        const short = render(<CookingLineRow line={lineOf('Stir it in.')} emphasis="other" />);

        expect(short.container.firstElementChild?.getAttribute('style')).toBeNull();
    });

    // 6.89 em. The narrowest page, less a scrollbar and the padding, holds 6.56; counting no scrollbar holds 7.11.
    it('sets apart a word the narrowest row cannot hold', () => {
        render(<CookingLineRow line={lineOf('Mediterranean')} emphasis="other" />);

        expect(screen.getByText(/Medi/).className).toContain('hyphens-manual');
    });
});

describe('the web line padding', () => {
    it('pads the step and the row with the class the wide-word width subtracts', () => {
        const { container } = render(
            <CookingStep label="Step 2 of 6" track={{ total: 6, position: 2 }} focus={lineOf(LINE)} then={[]} />,
        );

        expect(container.querySelector('section')?.className.split(' ')).toContain(WEB_LINE_GUTTER.webClassName);
        expect(screen.getByRole('checkbox').className.split(' ')).toContain(WEB_LINE_GUTTER.webClassName);
        expect(WEB_LINE_GUTTER).toEqual({ px: 8, webClassName: 'px-2' });
    });
});

describe('Up next at large text', () => {
    it('steps its lead down by the width of its own block, and breaks a wide word with soft hyphens', () => {
        const lead = 'Add Worcestershire.';
        render(
            <CookingStep
                label="Step 2 of 6"
                track={{ total: 6, position: 2 }}
                then={[]}
                upNext={{ overline: 'Up next · step 3', lead, rest: ['Whisk the Worcestershire in.'] }}
            />,
        );

        const block = screen.getByText('Up next · step 3').parentElement;
        const [first, second] = [...(block?.querySelectorAll<HTMLElement>('p') ?? [])].slice(1);

        expect(block?.className).toContain('[container-type:inline-size]');
        expect(first.style.fontSize).toContain('100cqi - 0rem - 13.2');
        expect(first.textContent).toContain('\u00ad');
        expect(second.textContent).toContain('\u00ad');
        expect(second.style.fontSize).toBe('');
    });
});

describe('CookingLineRow box beside a stepped-down line', () => {
    // A floated box taller than one drawn line would indent the second line too.
    it('is never taller than the line it floats beside', () => {
        render(<CookingLineRow line={lineOf(LINE)} emphasis="focus" />);

        const row = screen.getByRole('checkbox');

        expect(row.className).toContain('[&>:first-child]:max-h-(--cooking-line)');
        expect(row.style.getPropertyValue('--cooking-line')).toContain('100cqi - var(--cooking-inset) - 13.2');
    });
});

describe('CookingLineRow step down in a hanging row', () => {
    // Beside the box the words have the box and the gap less room, so the step down must count them.
    it('counts the padding alone, and the box and gap too once the hanging indent applies', () => {
        render(<CookingLineRow line={lineOf(LINE)} emphasis="focus" />);

        const row = screen.getByRole('checkbox');

        expect(row.className).toContain('[--cooking-inset:1rem]');
        const lost = lostRem('readingLarge');
        expect(row.className).toContain(
            `@min-[calc(${String(HANGING_INDENT_MIN_EM)}em_+_${lost}rem)]:[--cooking-inset:${lost}rem]`,
        );
    });
});
