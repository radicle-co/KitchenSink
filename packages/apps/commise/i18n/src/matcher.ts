import Negotiator from 'negotiator';

/**
 * Parse an HTTP `Accept-Language` header into language tags ordered by descending q-value, via
 * `negotiator`. An absent/empty header yields `[]`. Pure.
 */
export function localesFromAcceptLanguage(acceptLanguage: string | null | undefined): string[] {
    if (!acceptLanguage) {
        return [];
    }

    return new Negotiator({ headers: { 'accept-language': acceptLanguage } }).languages();
}
