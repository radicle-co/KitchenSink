'use client';

/**
 * The page's `rel=canonical` link: its own path under the address of the format locale (`/en-BR/...` names
 * `/en-001/...`). It guides search engines only and never redirects, so every region's address stays valid. React
 * hoists the `<link>` into `<head>`. Mounted by `[locale]/layout.tsx`, not by `appDocument`, because the global 404
 * page has no page to name.
 *
 * ⚠️ It takes the route tag, never `useLocale()`: the format tag is not an address of the page the person is on.
 *
 * @pattern Adapter binding Next's pathname hook and the route locale to the one head link a page carries.
 */
import { useRouteLocale } from '@commise/i18n/react';
import { usePathname } from 'next/navigation';
import type { ReactElement } from 'react';

import { withBasePath } from '@/lib/basePath';
import { canonicalPathFor } from '@/lib/canonicalPath';
import { isRoutableLocale } from '@/lib/i18n';

/**
 * Render the canonical link for the current address, or nothing when the provider's tag is no route locale.
 *
 * @componentKind orchestration
 */
export function CanonicalLink(): ReactElement | null {
    const route = useRouteLocale();
    const pathname = usePathname();

    return isRoutableLocale(route) ? (
        <link rel="canonical" href={withBasePath(canonicalPathFor(route, pathname))} />
    ) : null;
}
