/**
 * @module theme/tamaguiThemes — the colour roles, the surface-tone table and the cover tints as Tamagui's `light` and
 * `dark` themes.
 * Pure, and free of any Tamagui import.
 *
 * A theme key is a role name (`$paper`, `$ink`), or a surface tone's derived colour: `${tone}Fill`, `${tone}Press` and
 * `${tone}ChipFill`. The tone keys are generated from `SURFACE_TONE_NAMES`, never listed, so a tone added to the table
 * reaches the themes with no edit here. `proFill` and `proInk` are the PRO badge's own tone, so it moves with web. A
 * cover tint is `cover${Name}` (`$coverSteel`), generated from `COVER_TINT_NAMES`.
 *
 * @pattern Adapter — the role and surface-tone registries projected into Tamagui's theme shape
 */
import {
    chipFillRoleOf,
    DEFAULT_SURFACE_TONE,
    pressFillsOf,
    quietInkOf,
    SURFACE_TONE_NAMES,
    SURFACE_TONES,
    type PressScheme,
    type SurfaceTone,
} from '../surfaceTone/surfaceTone.js';
import { role, roleDark, type Role } from '../tokens/colors.js';
import { nativeTokens } from '../tokens/native.js';
import { COVER_TINT_NAMES, coverTint, coverTintDark, type CoverTintName } from '../tokens/covers.js';
import { proTone, proToneDark, type Tone } from '../tokens/tones.js';

/** A theme key that a surface tone adds beside the roles. */
export type SurfaceToneThemeKey = `${(typeof SURFACE_TONE_NAMES)[number]}${'Fill' | 'Press' | 'ChipFill'}`;

/** The PRO badge's pair, from its own tone (`tones.ts`). */
export const proThemeKeys = ['proFill', 'proInk'] as const;

/**
 * The keys Tamagui's own Sheet skin reads by bare name: its overlay is `shadow-color`. Supplied so the engine's default is
 * our scrim, and a device logs no unknown-colour warning.
 */
export const engineThemeKeys = ['shadow-color'] as const;

/** The elevation levels that draw a native shadow: every level of the table but the focus halo, which is no shadow. */
export const ELEVATION_LEVELS = ['sm', 'md', 'lg', 'xl'] as const;

/** A level of the elevation table that draws a shadow. */
export type ElevationLevel = (typeof ELEVATION_LEVELS)[number];

/** A theme key for one level's shadow colour (`elevationLgShadow`). */
export type ElevationThemeKey = `elevation${Capitalize<ElevationLevel>}Shadow`;

/** The theme key of a level's shadow colour. Pure. */
export const elevationThemeKeyOf = (level: ElevationLevel): ElevationThemeKey =>
    `elevation${level.charAt(0).toUpperCase()}${level.slice(1)}Shadow` as ElevationThemeKey;

/** Every elevation-shadow key, in table order. */
export const elevationThemeKeys: readonly ElevationThemeKey[] = ELEVATION_LEVELS.map(elevationThemeKeyOf);

/** A theme key for the engine. */
export type EngineThemeKey = (typeof engineThemeKeys)[number];

/** A theme key for the PRO pair. */
export type ProThemeKey = (typeof proThemeKeys)[number];

/** A theme key for a cover tint. */
export type CoverThemeKey = `cover${Capitalize<CoverTintName>}`;

const coverKeyOf = (name: CoverTintName): CoverThemeKey =>
    `cover${name.charAt(0).toUpperCase()}${name.slice(1)}` as CoverThemeKey;

/** Every cover-tint key, in table order. */
export const coverThemeKeys: readonly CoverThemeKey[] = COVER_TINT_NAMES.map(coverKeyOf);

/**
 * The keys a surface tone sets: the ink a bare `Text` takes, its muted form and the divider, and the four a Tamagui part reads. `color` is `ink` under
 * the name Tamagui reads; `ink` is also a role, so the parent already holds it.
 */
export const TONE_THEME_KEYS = [
    'ink',
    'color',
    'background',
    'backgroundPress',
    'borderColor',
    'inkMuted',
    'lineDivider',
    'ringColor',
] as const;

/** A key a surface tone sets. */
export type ToneThemeKey = (typeof TONE_THEME_KEYS)[number];

/** A sub-theme: only the keys that differ by tone. Tamagui merges the rest from the parent. */
export type ToneTheme = Readonly<Record<ToneThemeKey, string>>;

/** One scheme's theme: every role, each tone's fill, press and chip fill, the PRO pair, the engine and tone keys, and the cover tints. */
export type TamaguiTheme = Readonly<
    Record<
        Role | SurfaceToneThemeKey | ProThemeKey | EngineThemeKey | ToneThemeKey | CoverThemeKey | ElevationThemeKey,
        string
    >
>;

/** A sub-theme's name: the scheme, an underscore, the tone. The one place the name is built. */
export type ToneThemeName = `${PressScheme}_${SurfaceTone}`;

/**
 * The name of one scheme's sub-theme for a tone. Pure.
 *
 * @param scheme - The colour scheme.
 * @param tone - The surface tone.
 */
export function toneThemeName(scheme: PressScheme, tone: SurfaceTone): ToneThemeName {
    return `${scheme}_${tone}`;
}

/** Every sub-theme name, both schemes, in table order. */
export const toneThemeNames: readonly ToneThemeName[] = (['light', 'dark'] as const).flatMap((scheme) =>
    SURFACE_TONE_NAMES.map((tone) => toneThemeName(scheme, tone)),
);

/** Every surface-tone key, in table order. */
export const surfaceToneThemeKeys: readonly SurfaceToneThemeKey[] = SURFACE_TONE_NAMES.flatMap((tone) => [
    `${tone}Fill` as const,
    `${tone}Press` as const,
    `${tone}ChipFill` as const,
]);

function toneThemeOf(colors: Readonly<Record<Role, string>>, scheme: PressScheme, tone: SurfaceTone): ToneTheme {
    const row = SURFACE_TONES[tone];
    const ink = colors[row.ink];

    return {
        ink,
        color: ink,
        background: colors[row.fill],
        backgroundPress: pressFillsOf(colors, scheme)[tone],
        borderColor: colors.lineControl,
        ringColor: colors[row.ring],
        ...quietInkOf(colors, tone),
    };
}

function themeOf(
    colors: Readonly<Record<Role, string>>,
    scheme: PressScheme,
    pro: Tone,
    covers: Readonly<Record<CoverTintName, string>>,
): TamaguiTheme {
    const press = pressFillsOf(colors, scheme);
    const toneEntries = SURFACE_TONE_NAMES.flatMap((tone) => [
        [`${tone}Fill`, colors[SURFACE_TONES[tone].fill]],
        [`${tone}Press`, press[tone]],
        [`${tone}ChipFill`, colors[chipFillRoleOf(tone, scheme)]],
    ]);

    const coverEntries = COVER_TINT_NAMES.map((name) => [coverKeyOf(name), covers[name]]);
    // Each level's shadow colour, from the table the native shadow is composed from, so a colour is typed once.
    const elevationEntries = ELEVATION_LEVELS.map((level) => [
        elevationThemeKeyOf(level),
        nativeTokens.elevation[level].shadowColor,
    ]);

    return {
        ...colors,
        ...Object.fromEntries(toneEntries),
        ...Object.fromEntries(coverEntries),
        ...Object.fromEntries(elevationEntries),
        proFill: pro.fill,
        proInk: pro.text,
        'shadow-color': colors.scrim,
        // The parent holds the tone keys at the canvas, so a Tamagui part outside every surface reads the page.
        ...toneThemeOf(colors, scheme, DEFAULT_SURFACE_TONE),
    } as TamaguiTheme;
}

const light = themeOf(role, 'light', proTone, coverTint);

const dark = themeOf(roleDark, 'dark', proToneDark, coverTintDark);

const sources = { light: role, dark: roleDark } as const;

/** The themes: `light`, `dark`, and a partial `${scheme}_${tone}` sub-theme for each tone. */
export const tamaguiThemes: Readonly<Record<PressScheme, TamaguiTheme> & Record<ToneThemeName, ToneTheme>> = {
    light,
    dark,
    ...(Object.fromEntries(
        toneThemeNames.map((name) => {
            const [scheme, tone] = name.split('_') as [PressScheme, SurfaceTone];

            return [name, toneThemeOf(sources[scheme], scheme, tone)];
        }),
    ) as Record<ToneThemeName, ToneTheme>),
};
