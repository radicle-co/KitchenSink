'use client';

/**
 * The page's `rel=canonical` link: its own path under the address of the format locale (`/en-BR/...` names
 * `/en-001/...`). It guides search engines only and never redirects, so every region's address stays valid. React
 * hoists the `<link>` into `<head>`. Mounted by `[locale]/layout.tsx`, not by `appDocument`, because the global 404
 * page has no page to name.
 *
 * ⚠️ It takes the route tag, never `useLocale()`: the format tag is not an address of the page the person is on.
 *
 * @pattern Null Object render-wise (adds only a head link); reads the address through Next's router hook.
 * @componentKind orchestration
 */
import { useRouteLocale } from '@commise/i18n/react';
import { usePathname } from 'next/navigation';
import type { ReactElement } from 'react';

import { withBasePath } from '@/lib/basePath';
import { canonicalPathFor } from '@/lib/canonicalPath';

/** Render the canonical link for the current address. */
export function CanonicalLink(): ReactElement {
    return <link rel="canonical" href={withBasePath(canonicalPathFor(useRouteLocale(), usePathname()))} />;
}
