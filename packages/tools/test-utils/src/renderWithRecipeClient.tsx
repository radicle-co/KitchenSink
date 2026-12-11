import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { render, type RenderResult } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';

import { DEFAULT_ROUTE_LOCALE, type Locale } from '@commise/i18n';
import { LocaleProvider } from '@commise/i18n/react';
import type { RecipeServiceClient } from '@kitchensink/recipe-service-client';
import { RecipeServiceProvider } from '@kitchensink/recipe-service-client/hooks';

import { DesignSystemFrame } from './DesignSystemFrame.js';
import { makeTestQueryClient } from './testQueryClient.js';

/** Options accepted by {@link renderWithRecipeClient}. */
export interface RenderWithRecipeClientOptions {
    /** The locale supplied to `LocaleProvider`. Defaults to the route locale, `en-US`. */
    readonly locale?: Locale;
    /** A `QueryClient` to reuse across a render (e.g. to inspect its cache afterward). Defaults to a fresh,
     * retry-disabled instance per call. */
    readonly queryClient?: QueryClient;
}

/**
 * RTL custom-render helper for web container tests that exercise the REAL `@kitchensink/recipe-service-client`
 * hooks (rather than mocking the hooks module). Composes `LocaleProvider` + a `QueryClientProvider` +
 * `RecipeServiceProvider` around `ui` (and, in a native lane, the design system's `DesignSystemFrame`), so a test only needs to hand in a
 * {@link RecipeServiceClient} — typically
 * `createFakeRecipeServiceClient()` from `@kitchensink/recipe-service-client/testing`, stubbed per test with
 * `vi.spyOn` — instead of hand-mocking the hooks module's `Record<string, unknown>` return shapes.
 *
 * A hook rename or signature change now fails `tsc` at the `vi.spyOn` call site, not just the test assertion
 * at runtime — the type-safety win this helper exists for (see `docs/CODING_STANDARDS.md` / CP-6 T3).
 *
 * @param ui - The element to render (typically the container/component under test).
 * @param client - The `RecipeServiceClient` to provide (real instance, network-guarded — see
 *   `createFakeRecipeServiceClient`).
 * @param options - Optional locale / `QueryClient` overrides.
 * @returns RTL's own `render` result, unchanged.
 * @sideEffect Mounts a React tree in the jsdom document.
 */
export function renderWithRecipeClient(
    ui: ReactElement,
    client: RecipeServiceClient,
    options?: RenderWithRecipeClientOptions,
): RenderResult {
    const locale = options?.locale ?? DEFAULT_ROUTE_LOCALE;
    const queryClient = options?.queryClient ?? makeTestQueryClient();

    // Providers are supplied via RTL's `wrapper` option (not a hand-nested tree passed straight to `render`)
    // so the returned `rerender(ui)` re-applies the SAME provider stack around the new element instead of
    // replacing it wholesale — a container test that rerenders with new props would otherwise silently lose
    // its `RecipeServiceProvider`/`QueryClientProvider` context on the second render.
    function Wrapper({ children }: { readonly children: ReactNode }) {
        return (
            <DesignSystemFrame>
                <LocaleProvider locale={locale}>
                    <QueryClientProvider client={queryClient}>
                        <RecipeServiceProvider client={client}>{children}</RecipeServiceProvider>
                    </QueryClientProvider>
                </LocaleProvider>
            </DesignSystemFrame>
        );
    }

    return render(ui, { wrapper: Wrapper });
}
