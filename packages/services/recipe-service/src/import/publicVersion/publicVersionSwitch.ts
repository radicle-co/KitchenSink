/**
 * @module The switch of public versions (FR-090): one setting of the stage names the markets where the feature is
 * on. It takes no cook and no request, so no request can open it, and the cook's own market never gates publishing.
 *
 * @pattern Specification: {@link publicVersionsOpen} says whether the feature is on.
 */
import type { ConfigService } from '@nestjs/config';

import { ROUTE_REGIONS } from '@kitchensink/recipe-core/locales/route-regions';

import type { ApiConfig } from '../../config/config.types.js';

const KNOWN_MARKETS: ReadonlySet<string> = new Set(ROUTE_REGIONS);

/** The markets the setting names: codes are trimmed and upper-cased, and one that is no market is dropped. Pure. */
export function publicVersionMarketsOf(setting: string): ReadonlySet<string> {
    return new Set(
        setting
            .split(',')
            .map((code) => code.trim().toUpperCase())
            .filter((code) => KNOWN_MARKETS.has(code)),
    );
}

/** The markets the stage's configuration names. The one read of the setting. */
export function publicVersionMarketsIn(config: ConfigService<ApiConfig, true>): ReadonlySet<string> {
    return publicVersionMarketsOf(config.get('PUBLIC_VERSION_MARKETS', { infer: true }));
}

/** Whether public versions are on: at least one market is named. Pure. */
export function publicVersionsOpen(markets: ReadonlySet<string>): boolean {
    return markets.size > 0;
}
