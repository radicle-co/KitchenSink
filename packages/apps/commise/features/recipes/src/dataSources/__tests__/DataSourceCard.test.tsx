// @vitest-environment jsdom
/**
 * The web Data sources card (plan R55, design §S16): one source, under its name, with its licence, edition and credit.
 *
 * Every variant a source can arrive in is covered: a short name or none, converted or not, and an address that must
 * not become a link. The credit is asserted word for word and in its own language, because that is a licence term,
 * not presentation (CC BY 4.0 §3(a)(1), WCAG 2.2 SC 3.1.2).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';

import { containerLimitsOf } from '../__fixtures__/containerLimitsOf.js';
import { CIQUAL_SOURCE, SWISS_SOURCE, makeDataSource } from '../__fixtures__/makeDataSource.js';
import { DataSourceCard } from '../DataSourceCard.js';
import { sourceCardLayoutOf } from '../model.js';

afterEach(cleanup);

describe('DataSourceCard (web)', () => {
    // `buildSpec.md` §9.2: the heading is the PUBLISHER, the dataset's name under it.
    it('is a region named by its heading, the publisher, with the dataset name under it', () => {
        render(<DataSourceCard source={makeDataSource()} />);

        const card = screen.getByRole('region', {
            name: 'U.S. Department of Agriculture, Agricultural Research Service',
        });

        expect(
            within(card).getByRole('heading', {
                level: 2,
                name: 'U.S. Department of Agriculture, Agricultural Research Service',
            }),
        ).toBeTruthy();
        expect(within(card).getByText('FoodData Central')).toBeTruthy();
    });

    it('names the dataset once, whether or not it has a short name', () => {
        render(<DataSourceCard source={SWISS_SOURCE} />);

        expect(screen.getAllByText('Swiss Food Composition Database')).toHaveLength(1);
        expect(screen.getByRole('heading', { level: 2, name: SWISS_SOURCE.publisher })).toBeTruthy();
    });

    it('lays out its parts top to bottom in one order', () => {
        const { container } = render(<DataSourceCard source={CIQUAL_SOURCE} />);
        const leaves = [...container.querySelectorAll('h2, p, dt, dd, a')].filter(
            (node) => node.querySelector('h2, p, dt, dd, a') === null,
        );

        expect(leaves.map((node) => node.textContent)).toEqual([
            'Anses',
            'Ciqual French food composition table',
            'Edition',
            '2025',
            'License',
            'Licence Ouverte / Open Licence 2.0\u00a0↗',
            'Credit',
            'Anses. 2025. Table de composition nutritionnelle des aliments Ciqual.',
            'We converted some of its values to the units this app uses.',
            'Source website\u00a0↗',
        ]);
    });

    it('lists the edition, the licence and the credit as terms and values', () => {
        render(<DataSourceCard source={makeDataSource()} />);

        const terms = screen.getAllByRole('term').map((term) => term.textContent);

        expect(terms).toEqual(['Edition', 'License', 'Credit']);
        // The edition is cut into spans around its dates, so the whole value is read, letter for letter.
        expect(screen.getAllByRole('definition')[0]?.textContent).toBe(
            'SR Legacy 2018-04, Foundation 2026-04-30, FNDDS 2021-2023, Branded 2026-04-30',
        );
    });

    it('shows the credit word for word, marked with its own language', () => {
        render(<DataSourceCard source={CIQUAL_SOURCE} />);

        const credit = screen.getByText('Anses. 2025. Table de composition nutritionnelle des aliments Ciqual.');

        expect(credit.getAttribute('lang')).toBe('fr');
    });

    it('links the licence by its title, opening in a new tab without handing over this page', () => {
        render(<DataSourceCard source={makeDataSource()} />);

        const licence = screen.getByRole('link', { name: 'CC0 1.0 Universal, license for USDA (opens in a new tab)' });

        expect(licence.getAttribute('href')).toBe('https://creativecommons.org/publicdomain/zero/1.0/');
        expect(licence.getAttribute('target')).toBe('_blank');
        expect(licence.getAttribute('rel')).toBe('noopener noreferrer');
        expect(licence.textContent).toContain('CC0 1.0 Universal');
    });

    it('links the source’s website by name', () => {
        render(<DataSourceCard source={makeDataSource()} />);

        const website = screen.getByRole('link', { name: 'Source website, USDA (opens in a new tab)' });

        expect(website.getAttribute('href')).toBe('https://fdc.nal.usda.gov/');
        expect(website.textContent).toContain('Source website');
    });

    it('marks every outbound link with the arrow, hidden from assistive technology, and says it opens a new tab', () => {
        render(<DataSourceCard source={makeDataSource()} />);

        for (const link of screen.getAllByRole('link')) {
            expect(link.querySelector('[aria-hidden="true"]')?.textContent).toContain('↗');
            expect(link.getAttribute('aria-label')).toContain('(opens in a new tab)');
            expect(link.getAttribute('target')).toBe('_blank');
        }
    });

    it('keeps each date of the edition on one line', () => {
        render(<DataSourceCard source={makeDataSource()} />);

        const dates = [...(screen.getAllByRole('definition')[0]?.querySelectorAll('.whitespace-nowrap') ?? [])];

        expect(dates.map((date) => date.textContent)).toEqual(['2018-04', '2026-04-30', '2021-2023', '2026-04-30']);
    });

    it('underlines the words of each link and binds the silent arrow to the last word', () => {
        render(<DataSourceCard source={makeDataSource()} />);

        for (const link of screen.getAllByRole('link')) {
            const [words, arrow] = [...link.children];

            expect(words.className.split(' ')).toContain('underline');
            expect(arrow.textContent).toBe('\u00a0↗');
            expect(link.className.split(' ')).not.toContain('underline');
        }
    });

    // jsdom lays nothing out: this ties the container limits in the classes to the widths the model changes at.
    it('changes its layout at the widths the model names, 16 points to the rem', () => {
        const { container } = render(<DataSourceCard source={makeDataSource()} />);
        const limits = containerLimitsOf(container);

        expect(limits).toEqual([20, 36]);
        expect(limits.map((rem) => [sourceCardLayoutOf(rem * 16 - 1, 1), sourceCardLayoutOf(rem * 16, 1)])).toEqual([
            ['stacked', 'beside'],
            ['beside', 'roomy'],
        ]);
    });

    // jsdom applies no style sheet, so the look is held by the class names that carry it.
    it('paints the card, divides its rows and places the values with its classes', () => {
        render(<DataSourceCard source={makeDataSource()} />);
        const classesOf = (element: Element | null | undefined): readonly string[] =>
            element?.className.split(' ') ?? [];
        const [edition, licence] = screen.getAllByRole('definition');

        expect(classesOf(screen.getByRole('heading').parentElement)).toEqual(
            expect.arrayContaining(['bg-paper-raised', 'rounded-xl', 'shadow-md', 'ring-1', 'ring-raised-edge']),
        );
        expect(classesOf(edition.parentElement)).toEqual(
            expect.arrayContaining([
                'grid',
                'border-t',
                'border-line-divider',
                '@min-[20rem]/source:grid-cols-[4rem_minmax(0,1fr)]',
                '@min-[36rem]/source:grid-cols-[5rem_minmax(0,1fr)]',
            ]),
        );
        expect(classesOf(edition)).toEqual(expect.arrayContaining(['min-w-0', 'text-meta', 'text-ink']));
        expect(classesOf(licence?.parentElement)).toEqual(expect.arrayContaining(['border-t', 'border-line-divider']));
        expect(classesOf(screen.getAllByRole('definition')[2]?.parentElement)).toContain('rounded-md');
        expect(classesOf(licence)).toEqual(expect.arrayContaining(['-mt-3', '@min-[20rem]/source:mt-0']));
    });

    it('says the values were converted for a source the service marks converted', () => {
        render(<DataSourceCard source={CIQUAL_SOURCE} />);

        expect(screen.getByText('We converted some of its values to the units this app uses.')).toBeTruthy();
    });

    it('says nothing about conversion for a source the service does not mark converted', () => {
        render(<DataSourceCard source={makeDataSource({ converted: false })} />);

        expect(screen.queryByText('We converted some of its values to the units this app uses.')).toBeNull();
    });

    it('shows a licence whose address is not http(s) as its title alone, never as a link', () => {
        render(
            <DataSourceCard
                source={makeDataSource({ licenceUrl: 'javascript:alert(1)', homepage: 'ftp://x.example' })}
            />,
        );

        expect(screen.queryAllByRole('link')).toHaveLength(0);
        expect(screen.getByText('CC0 1.0 Universal')).toBeTruthy();
    });

    it('gives a licence that is not a link the box of the link, and leaves no empty website wrapper', () => {
        render(<DataSourceCard source={makeDataSource()} />);
        const box = (element: Element): readonly string[] =>
            element.className.split(' ').filter((name) => /^(inline-block|py-|align-)/u.test(name));
        const linkBox = box(screen.getByRole('link', { name: /license for USDA/u }));
        cleanup();

        const { container } = render(
            <DataSourceCard source={makeDataSource({ licenceUrl: 'javascript:alert(1)', homepage: 'tel:+1' })} />,
        );

        expect(linkBox).toContain('py-3');
        expect(box(screen.getByText('CC0 1.0 Universal'))).toEqual(linkBox);
        expect([...container.querySelectorAll('div')].filter((node) => node.textContent === '')).toEqual([]);
    });
});
