import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { LocalizedMessages } from '../dictionary.js';
import { LocaleProvider, useLocale, useMessages, useRouteLocale } from '../react.js';

interface Copy {
    readonly greeting: string;
}

const messages: LocalizedMessages<Copy> = { en: { greeting: 'Hello' } };

/** 8 December 2026, 15:04 UTC: the one instant the date rows format. */
const INSTANT = new Date('2026-12-08T15:04:00Z');

function Probe() {
    const route = useRouteLocale();
    const format = useLocale();
    const date = new Intl.DateTimeFormat(format, { dateStyle: 'medium', timeZone: 'UTC' }).format(INSTANT);

    return (
        <ul>
            <li>route:{route}</li>
            <li>format:{format}</li>
            <li>text:{useMessages(messages).greeting}</li>
            <li>date:{date}</li>
        </ul>
    );
}

function renderAt(locale: string) {
    render(
        <LocaleProvider locale={locale}>
            <Probe />
        </LocaleProvider>,
    );
}

describe('the provider carries { route, format } (R2-KTD4)', () => {
    it('en-GB: route en-GB, format en-GB, plain English text, the UK date', () => {
        renderAt('en-GB');

        expect(screen.getByText('route:en-GB')).toBeTruthy();
        expect(screen.getByText('format:en-GB')).toBeTruthy();
        expect(screen.getByText('text:Hello')).toBeTruthy();
        expect(screen.getByText('date:8 Dec 2026')).toBeTruthy();
    });

    it('en-XA: the accented pseudo text (from the route), and the US date (from the format tag)', () => {
        renderAt('en-XA');

        expect(screen.getByText('route:en-XA')).toBeTruthy();
        expect(screen.getByText('format:en-US')).toBeTruthy();
        expect(screen.queryByText('text:Hello')).toBeNull();
        expect(screen.getByText(/^text:.*[^\p{ASCII}]/u)).toBeTruthy();
        expect(screen.getByText('date:Dec 8, 2026')).toBeTruthy();
    });

    it('en-BR: the address stays en-BR, formats as en-001', () => {
        renderAt('en-BR');

        expect(screen.getByText('route:en-BR')).toBeTruthy();
        expect(screen.getByText('format:en-001')).toBeTruthy();
        expect(screen.getByText('date:8 Dec 2026')).toBeTruthy();
    });

    it('en-US: both tags are en-US and the US date shows', () => {
        renderAt('en-US');

        expect(screen.getByText('route:en-US')).toBeTruthy();
        expect(screen.getByText('format:en-US')).toBeTruthy();
        expect(screen.getByText('date:Dec 8, 2026')).toBeTruthy();
    });

    it('with no provider both tags are the catalog default en, and text still resolves (qse, S2 follow-up)', () => {
        render(<Probe />);

        expect(screen.getByText('route:en')).toBeTruthy();
        expect(screen.getByText('format:en')).toBeTruthy();
        expect(screen.getByText('text:Hello')).toBeTruthy();
    });

    it('a tag that is no route locale passes through as both tags (catalog-only fixtures)', () => {
        renderAt('es');

        expect(screen.getByText('route:es')).toBeTruthy();
        expect(screen.getByText('format:es')).toBeTruthy();
    });
});
