/**
 * The native Data sources card (plan R55, design §S16), rendered through react-native-web under jsdom.
 *
 * The native leaf hands a link to the OS (`Linking.openURL`), which dispatches any scheme it is given, so the address
 * gate is the boundary here: a source whose address is not http(s) gets no tap target at all. The credit is shown word
 * for word, and carries its language through `accessibilityLanguage`, which iOS reads and Android has no form of.
 */
import { role, roleDark } from '@commise/ui/colors';
import { elevationBoxShadow } from '@commise/ui/testing/elevation-shadow';
import { rgb } from '@commise/ui/testing/system-color-scheme';
import { render, renderWithTamagui, resolvedColour, resolvedStyle } from '@commise/ui/testing/tamagui';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const env = vi.hoisted(() => ({ width: 390, fontScale: 1 }));

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        useWindowDimensions: () => ({ ...actual.useWindowDimensions(), ...env }),
    };
});

// `accessibilityLanguage` is iOS's; the browser build of the design-system Text maps only `lang`, so under jsdom the
// prop would vanish and no test could see it. This forwards it to `lang` the way VoiceOver consumes it, and changes
// nothing else.
vi.mock('@commise/ui/text', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@commise/ui/text')>();
    const { createElement } = await import('react');

    const Text = (props: ComponentProps<typeof actual.Text> & { readonly accessibilityLanguage?: string }) => {
        const withLanguage = { ...props, lang: props.accessibilityLanguage };

        return createElement(actual.Text, withLanguage);
    };

    return { ...actual, Text };
});

import { CIQUAL_SOURCE, SWISS_SOURCE, makeDataSource } from '../__fixtures__/makeDataSource.js';
// Explicit `.native.js` — tsc and the native config's resolver both map it to the `.native.tsx` leaf.
import { DataSourceCard } from '../DataSourceCard.native.js';

afterEach(() => {
    cleanup();
    Object.assign(env, { width: 390, fontScale: 1 });
});

const CIQUAL_CREDIT = 'Anses. 2025. Table de composition nutritionnelle des aliments Ciqual.';
const USDA_LICENCE = 'CC0 1.0 Universal, license for USDA';

/** The painted card: the heading's parent. */
const cardOf = (heading: string): Element => screen.getByRole('heading', { name: heading }).parentElement as Element;

/** The row a term heads: the term's frame's parent. */
const rowOf = (term: string): Element => screen.getByText(term).parentElement?.parentElement as Element;

/** The one child of a link: its touch box. */
const touchBoxOf = (name: string): Element => screen.getByRole('link', { name }).firstElementChild as Element;

/** Every element under a root that draws text of its own. */
const textsOf = (root: Element): readonly Element[] =>
    [...root.querySelectorAll('*')].filter((node) => node.childElementCount === 0 && node.textContent !== '');

describe('DataSourceCard (native)', () => {
    // D15: colour comes from the scheme's roles, not from a palette baked into a static sheet.
    it.each(['light', 'dark'] as const)(
        'paints the heading, the name and the licence link from the %s roles',
        (scheme) => {
            const colors = scheme === 'dark' ? roleDark : role;

            renderWithTamagui(<DataSourceCard source={makeDataSource()} onOpen={vi.fn()} />, scheme);

            const heading = screen.getByRole('heading', {
                name: 'U.S. Department of Agriculture, Agricultural Research Service',
            });

            expect(resolvedColour(heading, 'color')).toBe(rgb(colors.ink));
            expect(resolvedColour(screen.getByText('FoodData Central'), 'color')).toBe(rgb(colors.ink));
            expect(resolvedColour(screen.getByText('CC0 1.0 Universal'), 'color')).toBe(rgb(colors.actionText));

            const card = cardOf('U.S. Department of Agriculture, Agricultural Research Service');

            expect(resolvedColour(card, 'backgroundColor')).toBe(rgb(colors.paperRaised));
            expect(resolvedColour(card, 'borderTopColor')).toBe(rgb(colors.raisedEdge));
            expect(resolvedStyle(card, 'boxShadow')).toBe(elevationBoxShadow('md'));
            expect(resolvedColour(rowOf('Credit'), 'backgroundColor')).toBe(rgb(colors.accentTint));
        },
    );

    it('lays out its parts top to bottom in one order', () => {
        render(<DataSourceCard source={CIQUAL_SOURCE} onOpen={vi.fn()} />);

        expect(textsOf(cardOf('Anses')).map((node) => node.textContent)).toEqual([
            'Anses',
            'Ciqual French food composition table',
            'Edition',
            '2025',
            'License',
            'Licence Ouverte / Open Licence 2.0',
            '\u00a0↗',
            'Credit',
            CIQUAL_CREDIT,
            'We converted some of its values to the units this app uses.',
            'Source website',
            '\u00a0↗',
        ]);
    });

    it('gives each link a 48 point touch box with no negative margin', () => {
        render(<DataSourceCard source={makeDataSource()} onOpen={vi.fn()} />);

        for (const link of screen.getAllByRole('link')) {
            const box = link.firstElementChild as Element;

            expect(link.childElementCount).toBe(1);
            expect(resolvedStyle(box, 'minHeight')).toBe('48px');
            expect(resolvedStyle(box, 'marginTop')).not.toContain('-');
            expect(resolvedStyle(box, 'marginBottom')).not.toContain('-');
        }
    });

    it.each(['light', 'dark'] as const)('underlines the words of a link and keeps the arrow silent, %s', (scheme) => {
        const colors = scheme === 'dark' ? roleDark : role;
        renderWithTamagui(<DataSourceCard source={makeDataSource()} onOpen={vi.fn()} />, scheme);

        const [words, arrow] = textsOf(touchBoxOf(USDA_LICENCE));

        expect(resolvedStyle(words, 'textDecorationLine')).toBe('underline');
        expect(arrow.textContent).toBe('\u00a0↗');
        expect(arrow.getAttribute('aria-hidden')).toBe('true');

        for (const part of [words, arrow]) {
            expect(resolvedColour(part, 'color')).toBe(rgb(colors.actionText));
            expect(resolvedStyle(part, 'fontSize')).toBe('14px');
        }
    });

    it('gives a licence that is not a link the box of the link', () => {
        render(<DataSourceCard source={makeDataSource()} onOpen={vi.fn()} />);
        const box = (element: Element): readonly string[] =>
            (['minHeight', 'paddingTop', 'paddingBottom'] as const).map((name) => resolvedStyle(element, name));
        const linkBox = box(touchBoxOf(USDA_LICENCE));
        cleanup();

        render(<DataSourceCard source={makeDataSource({ licenceUrl: 'tel:+1' })} onOpen={vi.fn()} />);

        expect(linkBox).toEqual(['48px', '14px', '14px']);
        expect(box(screen.getByText('CC0 1.0 Universal').parentElement as Element)).toEqual(linkBox);
    });

    it('limits no line and fixes no height, and sizes its text with the system scale up to the cap', () => {
        const sizesAt = (scale: number): readonly number[] => {
            renderWithTamagui(<DataSourceCard source={CIQUAL_SOURCE} onOpen={vi.fn()} />, 'light', scale);
            const card = cardOf('Anses');

            for (const node of card.querySelectorAll('*')) {
                expect(resolvedStyle(node, 'height')).toBe('auto');
                expect(resolvedStyle(node, 'webkitLineClamp')).toBe('');
                // A limit of one line is written as no wrapping, not as a clamp.
                expect(resolvedStyle(node, 'whiteSpace')).not.toBe('nowrap');
            }

            const sizes = textsOf(card).map((node) => Number.parseFloat(resolvedStyle(node, 'fontSize')));
            cleanup();

            return sizes;
        };

        // The heading is `sectionTitle`, which the design system caps at 1.5; every other text grows to 2.
        const [heading, ...rest] = sizesAt(1);

        expect(sizesAt(3.1)).toEqual([heading * 1.5, ...rest.map((size) => size * 2)]);
    });

    // `sourceCardLayoutOf` reads the content width over the CAPPED text scale: 358 of content is beside, 288 and 358 at
    // twice the text size are stacked, 992 is roomy, and 992 at the capped 2 is beside, with a column twice as wide.
    it.each([
        [390, 1, '64px', '0', 'row'],
        [320, 1, 'auto', '-14px', 'column'],
        [390, 2, 'auto', '-14px', 'column'],
        [1024, 1, '80px', '0', 'row'],
        [1024, 3.1, '128px', '0', 'row'],
    ])(
        'at a %d point window and text scale %d sets the term frame %s wide and moves the licence value %s',
        (width, fontScale, term, moved, direction) => {
            Object.assign(env, { width, fontScale });
            render(<DataSourceCard source={makeDataSource()} onOpen={vi.fn()} />);

            const [termFrame, valueFrame] = [...rowOf('License').children];

            expect(resolvedStyle(rowOf('License'), 'flexDirection')).toBe(direction);
            expect(resolvedStyle(termFrame, 'width')).toBe(term);
            expect(resolvedStyle(valueFrame, 'marginTop')).toBe(moved);
            expect(resolvedStyle(touchBoxOf(USDA_LICENCE), 'marginTop')).toBe('0');
        },
    );

    // The credit's fill reaches past the text and gives the reach back as padding; the card pads more when roomy.
    it.each([
        [390, '8px', '20px', '20px', '8px'],
        [1024, '12px', '28px', '24px', '12px'],
    ])('at a %d point window lets the credit fill reach %s past the text', (width, reach, padding, top, bottom) => {
        env.width = width;
        render(<DataSourceCard source={makeDataSource()} onOpen={vi.fn()} />);

        const credit = rowOf('Credit');

        expect(resolvedStyle(credit, 'marginInline')).toBe(`-${reach}`);
        expect(resolvedStyle(credit, 'paddingInline')).toBe(reach);
        const card = cardOf(makeDataSource().publisher);
        expect(resolvedStyle(card, 'paddingInline')).toBe(padding);
        expect(resolvedStyle(card, 'paddingTop')).toBe(top);
        expect(resolvedStyle(card, 'paddingBottom')).toBe(bottom);
        // The License term stands on the first line of its link.
        expect(resolvedStyle(rowOf('License').firstElementChild as Element, 'paddingTop')).toBe('14px');
    });

    // The value takes what the term leaves, and shrinks to it, so a long value wraps.
    it('rounds the card and lets each value take the rest of its row', () => {
        render(<DataSourceCard source={makeDataSource()} onOpen={vi.fn()} />);
        const value = rowOf('Edition').lastElementChild as Element;

        expect(resolvedStyle(cardOf(makeDataSource().publisher), 'borderTopLeftRadius')).toBe('24px');
        expect(resolvedStyle(rowOf('Credit'), 'borderTopLeftRadius')).toBe('12px');
        expect(resolvedStyle(value, 'flexGrow')).toBe('1');
        expect(resolvedStyle(value, 'flexShrink')).toBe('1');
    });

    it('draws no empty website wrapper', () => {
        const source = makeDataSource({ homepage: 'tel:+1', converted: false });
        render(<DataSourceCard source={source} onOpen={vi.fn()} />);

        // The heading, the name and the rows.
        expect(cardOf(source.publisher).childElementCount).toBe(3);
    });

    // `buildSpec.md` §9.2, as on web: the heading is the PUBLISHER, the dataset's name under it.
    it('heads the card with the publisher, then shows the dataset name', () => {
        render(<DataSourceCard source={makeDataSource()} onOpen={vi.fn()} />);

        expect(
            screen.getByRole('heading', { name: 'U.S. Department of Agriculture, Agricultural Research Service' }),
        ).toBeTruthy();
        expect(screen.getByText('FoodData Central')).toBeTruthy();
    });

    it('names the dataset once, whether or not it has a short name', () => {
        render(<DataSourceCard source={SWISS_SOURCE} onOpen={vi.fn()} />);

        expect(screen.getByRole('heading', { name: SWISS_SOURCE.publisher })).toBeTruthy();
        expect(screen.getAllByText('Swiss Food Composition Database')).toHaveLength(1);
    });

    it('labels the edition, the licence and the credit, and shows the credit word for word', () => {
        render(<DataSourceCard source={CIQUAL_SOURCE} onOpen={vi.fn()} />);

        expect(screen.getByText('Edition')).toBeTruthy();
        expect(screen.getByText('License')).toBeTruthy();
        expect(screen.getByText('Credit')).toBeTruthy();
        expect(screen.getByText('Anses. 2025. Table de composition nutritionnelle des aliments Ciqual.')).toBeTruthy();
    });

    it('gives the credit its own language, which VoiceOver reads it in (SC 3.1.2)', () => {
        render(<DataSourceCard source={CIQUAL_SOURCE} onOpen={vi.fn()} />);

        const credit = screen.getByText('Anses. 2025. Table de composition nutritionnelle des aliments Ciqual.');

        expect(credit.getAttribute('lang')).toBe('fr');
    });

    it('opens the licence in the system browser, through the injected adapter, by its accessible name', async () => {
        const onOpen = vi.fn();
        render(<DataSourceCard source={makeDataSource()} onOpen={onOpen} />);

        await userEvent.click(screen.getByRole('link', { name: 'CC0 1.0 Universal, license for USDA' }));

        expect(onOpen).toHaveBeenCalledWith('https://creativecommons.org/publicdomain/zero/1.0/');
    });

    it('opens the source’s website by its accessible name', async () => {
        const onOpen = vi.fn();
        render(<DataSourceCard source={makeDataSource()} onOpen={onOpen} />);

        await userEvent.click(screen.getByRole('link', { name: 'Source website, USDA' }));

        expect(onOpen).toHaveBeenCalledWith('https://fdc.nal.usda.gov/');
    });

    it('says the values were converted only for a source the service marks converted', () => {
        render(<DataSourceCard source={CIQUAL_SOURCE} onOpen={vi.fn()} />);
        expect(screen.getByText('We converted some of its values to the units this app uses.')).toBeTruthy();

        cleanup();

        render(<DataSourceCard source={makeDataSource({ converted: false })} onOpen={vi.fn()} />);
        expect(screen.queryByText('We converted some of its values to the units this app uses.')).toBeNull();
    });

    it('offers no tap target for an address the OS must never be handed', () => {
        const onOpen = vi.fn();
        render(
            <DataSourceCard
                source={makeDataSource({ licenceUrl: 'intent://scan/#Intent;end', homepage: 'tel:+15551234567' })}
                onOpen={onOpen}
            />,
        );

        expect(screen.queryAllByRole('link')).toHaveLength(0);
        expect(screen.getByText('CC0 1.0 Universal')).toBeTruthy();
        expect(onOpen).not.toHaveBeenCalled();
    });
});
