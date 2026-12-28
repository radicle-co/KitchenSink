/**
 * @module @commise/ui/tokens/publicPage — the colours of a web page that anybody may read: its ground, the sea that
 * decorates it, and the floating header's glass, edges and shadows. Web only; the app draws its own header. The values
 * are the designer's, and none is derived here.
 *
 * The keys are the custom-property names (without `--`) that `themeCss.ts` emits, the light record in `@theme` and the
 * dark record in the dark block.
 */
import { palette, tint } from './colors.js';

/** The names, each with its value in one theme. */
export interface PublicPageTokens {
    /** The page's ground, a ramp that the page's own CSS paints. Not a `--background-image-*` utility. */
    readonly 'public-ground': string;
    /** The three waves, from the back to the front. */
    readonly 'color-sea-back': string;
    readonly 'color-sea-middle': string;
    readonly 'color-sea-front': string;
    /** The header's logo. */
    readonly 'color-public-logo': string;
    /** The header's glass fill, used only where the whole filter is supported. */
    readonly 'color-capsule-fill': string;
    /** The colour that fades in behind the header once the page moves. */
    readonly 'color-capsule-fade': string;
    /** {@link PublicPageTokens['color-capsule-fade']} on the data sources page, whose dark ground is lighter. */
    readonly 'color-capsule-fade-data-sources': string;
    /** The line and the shadow outside the header. */
    readonly 'capsule-shadow': string;
    /** The shade inside the glass. */
    readonly 'capsule-shade': string;
    /** The edge of light around the glass. */
    readonly 'capsule-edge': string;
}

/** The edge of light: its colour at both ends, and at the middle. */
function edgeOfLight(end: string, middle: string): string {
    return `linear-gradient(100deg, ${end}, ${middle} 30%, ${middle} 66%, ${end})`;
}

export const publicPage: PublicPageTokens = {
    'public-ground': 'linear-gradient(180deg, #D3E3F0 0, #E6EEF4 420px, #F4F3F0 1100px, #FAF6EF 1900px)',
    'color-sea-back': '#C6D8E8',
    'color-sea-middle': '#B2CADF',
    'color-sea-front': '#9FBCD6',
    'color-public-logo': palette.steel,
    'color-capsule-fill': tint('#FAFDFF', 0.54),
    'color-capsule-fade': palette.fog,
    'color-capsule-fade-data-sources': palette.fog,
    'capsule-shadow': `0 0 0 0.5px ${tint('#1E3C5A', 0.2)}, 0 1px 3px ${tint('#14283C', 0.1)}, 0 10px 28px -8px ${tint('#14283C', 0.34)}`,
    'capsule-shade': `inset 0 0 9px ${tint(palette.steel, 0.16)}, inset 0 2px 3px -1px ${tint('#FFFFFF', 0.95)}`,
    'capsule-edge': edgeOfLight(tint('#FFFFFF', 0.95), tint('#FFFFFF', 0.28)),
};

export const publicPageDark: PublicPageTokens = {
    'public-ground': 'linear-gradient(180deg, #213A50 0, #1E3447 700px)',
    'color-sea-back': '#36506A',
    'color-sea-middle': '#2B455C',
    'color-sea-front': '#21384C',
    'color-public-logo': palette['steel-light'],
    'color-capsule-fill': tint('#12202E', 0.4),
    'color-capsule-fade': '#141E28',
    'color-capsule-fade-data-sources': '#1E3447',
    'capsule-shadow': `0 0 0 0.5px ${tint('#000000', 0.35)}, 0 1px 3px ${tint('#000000', 0.3)}, 0 12px 30px -8px ${tint('#000000', 0.6)}`,
    'capsule-shade': `inset 0 0 9px ${tint('#000000', 0.3)}, inset 0 2px 3px -1px ${tint('#D6E8F8', 0.5)}`,
    'capsule-edge': edgeOfLight(tint('#D6E8F8', 0.5), tint('#D6E8F8', 0.1)),
};
