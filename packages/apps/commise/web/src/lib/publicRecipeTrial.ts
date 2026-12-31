// Trial of the public address on a preview. Not for main.
import { NextResponse, type NextRequest } from 'next/server';

import { localeRedirectPath, negotiateLocale } from '@/lib/i18n';

/** What the trial page draws. The id itself is the switch, so no setting and no shared state is needed. */
export type TrialResult = 'open' | 'notAvailable' | 'couldNotLoad';

/** `okuntil-<epoch s>…` works, then fails; `failuntil-<epoch s>…` fails, then works; `ok…` works. Pure. */
export function trialResult(id: string, now: number): TrialResult {
    const timed = /^(ok|fail)until-(\d+)/.exec(id);

    if (timed) {
        const before = now < Number(timed[2]) * 1000;

        return before === (timed[1] === 'ok') ? 'open' : 'couldNotLoad';
    }

    if (id.startsWith('err')) {
        return 'couldNotLoad';
    }

    return id.startsWith('ok') ? 'open' : 'notAvailable';
}

/**
 * The public branch, ahead of the sign-in library: an answer for a `recipe` address, else `undefined`.
 * One `307` fixes locale and query; an id that starts with `gone` answers `410`.
 */
export function publicRecipeTrial(req: NextRequest): NextResponse | undefined {
    const [, first = '', second, id = ''] = req.nextUrl.pathname.split('/');
    const localeLess = first === 'recipe';

    if (!localeLess && second !== 'recipe') {
        return undefined;
    }

    const locale = negotiateLocale(req.headers.get('accept-language'));
    const redirectPath = localeRedirectPath(req.nextUrl.pathname, locale);
    const keepsRsc = req.headers.get('rsc') === '1';
    const extraQuery = [...req.nextUrl.searchParams.keys()].some((key) => !(keepsRsc && key === '_rsc'));

    if (redirectPath !== null || extraQuery) {
        const url = req.nextUrl.clone();
        url.pathname = redirectPath ?? url.pathname;
        url.search = '';
        const response = NextResponse.redirect(url, 307);
        response.headers.set('Cache-Control', 'private, no-store');
        response.headers.set('Vercel-CDN-Cache-Control', 'no-store');

        return response;
    }

    if (id.startsWith('gone') && id !== 'gone-page') {
        const url = req.nextUrl.clone();
        url.pathname = `/${first}/recipe/gone-page`;

        return NextResponse.rewrite(url, { status: 410 });
    }

    return NextResponse.next();
}
