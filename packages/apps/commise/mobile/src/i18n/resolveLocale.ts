import { negotiateRouteLocale, type RouteLocale } from '@kitchensink/recipe-core/locales/route-locales';

/**
 * Resolve the app's route locale from the phone's region (`getLocales()[0].regionCode` of expo-localization, which
 * follows iOS's Region setting): `en-<region>` for an assigned region, `en-001` for the five regions a phone offers
 * that ISO has not assigned, and `en-US` for no region or one that is no region. The rule is recipe-core's
 * `negotiateRouteLocale`, the one the web uses, so a phone and a browser in one region agree. Strings still come from
 * the `en` catalog through the dictionary's fallback. Pure; the device read and the re-render live in `LocaleProvider`.
 *
 * @param regionCode - The first device locale's region, or nothing when there is none.
 */
export function resolveDeviceLocale(regionCode: string | null | undefined): RouteLocale {
    return negotiateRouteLocale([`en-${regionCode ?? ''}`]);
}
