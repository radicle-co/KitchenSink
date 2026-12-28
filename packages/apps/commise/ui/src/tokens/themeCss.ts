/**
 * @module tokens/themeCss — the ONE authoritative composition of the Tailwind v4 `theme.css` artifact.
 *
 * `scripts/generateTheme.mjs` writes this string to `dist/theme.css`, which the web app imports as its only
 * stylesheet (`web/src/app/globals.css`). Tailwind reads the `@theme` block and derives every colour/spacing/
 * radius/shadow utility from it, so this function IS the web design system's entry point.
 *
 * ## Why the composition lives here and not in the generator script
 *
 * It used to live in the script, and the byte-identity test in `__tests__/webTokens.snapshot.test.ts`
 * RE-IMPLEMENTED it line for line in order to snapshot it. That is the same knowledge — "how a token map
 * becomes a custom property" — written twice, in two languages' worth of loops, kept in agreement only by
 * convention: the test could not fail when the generator drifted, because the test never ran the generator.
 * Extracting the pure composition gives both callers one source, so the snapshot now guards the real artifact.
 *
 * The module is pure and imports only other token modules (no `node:fs`, no platform API), which is what lets
 * the test import it directly while the script keeps sole responsibility for touching the filesystem.
 *
 * ## ⚠️ The prefix is a Tailwind NAMESPACE, not a free-form name — and there is deliberately NO `--spacing-*`
 *
 * Every prefix below must be one of Tailwind v4's theme namespaces. Naming them after the source variable is
 * what produced two shipped defects: `--font-size-*` / `--line-height-*` are not namespaces (v4 uses
 * `--text-*` / `--leading-*`), so the type ramp compiled to nothing; and `--spacing-*` IS one, so emitting the
 * DS ramp there silently REDEFINED every numeric utility — `size-8` became 64px where the mockups and the
 * native leaves both mean 32px, while `h-14`/`min-h-11` kept resolving through the default `--spacing` base,
 * leaving one stylesheet with two spacing systems.
 *
 * `scale.spacing` is therefore NOT emitted at all, on purpose. Its ramp — 0, 4, 8, 12, 16, 24, 32, 48, 64,
 * 96px — is a strict SUBSET of Tailwind's own 4px ramp (steps 0-4, 6, 8, 12, 16, 24), so emitting it can only
 * ever collide: it adds no value a plain `p-6` cannot already express. Web gets its spacing from Tailwind's
 * single `--spacing` base; `scale.spacing` remains the numeric source for NATIVE, which has no such base.
 *
 * Do not add a `--spacing-*` block back, and do not "fix" a size by defining the missing step. Any new token
 * family must be checked against Tailwind's namespace list first, and covered by the compiled-output test.
 */
import {
    FAB_BOTTOM_MARGIN_PX,
    FAB_FLOATS_FROM_HEIGHT_PX,
    FAB_RESERVED_BOTTOM_PX,
} from '../createFab/createFabPolicy.js';
import { ALARM_SHORT_BELOW_REM, ALARM_TWO_COLUMN_MIN_WIDTH_PX } from '../layout/alarmTwoColumn.js';
import {
    chipFillRoleOf,
    chipFillVarOf,
    chipPressToneOf,
    chipPressVarOf,
    pressFillsOf,
    pressVarOf,
    SURFACE_TONE_NAMES,
} from '../surfaceTone/surfaceTone.js';
import { palette, role, roleDark, semantic, semanticDark } from './colors.js';
import { coverTint, coverTintDark } from './covers.js';
import { difficultyTone, difficultyToneDark, proTone, proToneDark, type Difficulty, type Tone } from './tones.js';
import { kebab, pxToRemUnit } from './emit.js';
import { barMaterial } from './barMaterial.js';
import { gradient, gradientCss, heroDark } from './gradients.js';
import {
    containerThreshold,
    contentWidth,
    pinnedBarHeight,
    snackbarMaxWidth,
    snackbarMessageBasis,
    viewportThreshold,
} from './layout.js';
import { motionKeyframes, motionThemeDeclarations } from './motion.js';
import { publicPage, publicPageDark, type PublicPageTokens } from './publicPage.js';
import { radius } from './radius.js';
import { shadows } from './shadows.js';
import { fonts, fontSizes, fontWeights, webTypeRoles } from './typography.js';

/** A token map as emitted: keys become custom-property suffixes, values are written verbatim. */
type TokenMap = Readonly<Record<string, string | number>>;

/** Emit one `--{prefix}-{key}: {value};` declaration per entry, preserving insertion order. Pure. */
function declarations(prefix: string, tokens: TokenMap, kebabKeys = true): readonly string[] {
    return Object.entries(tokens).map(([key, value]) => `    --${prefix}-${kebabKeys ? kebab(key) : key}: ${value};`);
}

/**
 * The app-wide CANVAS gradient, as `--background-image-hero`.
 *
 * `gradient.hero` is the flat canvas wash all nine screens paint on `body`.
 * It is emitted here for one reason: the web canvas can only be painted from STYLESHEET position. `<body>`'s background is not a React element's inline style, so `globals.css`
 * needs a custom property to reference; native takes the identical spec through `GradientSurface` /
 * `toNativeGradient`, so neither platform re-spells the ramp.
 *
 * **`--background-image-*` is Tailwind v4's namespace for `bg-*` image utilities — verified by compiling it,
 * not inferred from the variable's name.** That distinction is the whole lesson of this module's header: a
 * prefix that merely reads well (`--gradient-*`) is not a namespace, so it emits a `:root` property that
 * generates NO utility — the `--font-size-*` failure that left 324 type-ramp call sites with no CSS. Adding a
 * NAMED key to a live namespace is also categorically different from the `--spacing-*` hijack: it introduces
 * `bg-hero` and redefines nothing Tailwind ships.
 *
 * Only the canvas ramp is emitted. `brand` already reaches the web as the Button's `from-steel
 * to-ocean-dark` utilities and `scrim` as the recipe-detail cover's own, so emitting those would create a
 * second web representation of one piece of knowledge.
 */
function canvasGradientDeclarations(): readonly string[] {
    return [`    --background-image-hero: ${gradientCss(gradient.hero)};`];
}

/**
 * The type roles (§1.5) as `--text-{role}` plus the sub-properties Tailwind v4 folds into the `text-{role}` utility
 * (`--line-height` and `--font-weight`, each behind its `--tw-*` override, so an explicit `leading-*`
 * or `font-*` class still wins).
 *
 * One role shares a name with the older ramp (`caption`). For that one the size is NOT declared again — the
 * ramp already declares it — and only the sub-properties are added. A role whose size disagrees with the ramp entry of
 * the same name throws, because two declarations of one custom property would let the later one win silently.
 *
 * @throws Error when a role and a ramp entry of the same name state different sizes.
 */
function typeRoleDeclarations(): readonly string[] {
    const ramp: Readonly<Record<string, string>> = fontSizes;

    return Object.entries(webTypeRoles).flatMap(([name, spec]) => {
        const declared = ramp[name];

        if (declared !== undefined && declared !== spec.size) {
            throw new Error(`Type role "${name}" is ${spec.size} but the ramp's --text-${name} is ${declared}.`);
        }

        return [
            ...(declared === undefined ? [`    --text-${name}: ${spec.size};`] : []),
            `    --text-${name}--line-height: ${spec.lineHeight};`,
            `    --text-${name}--font-weight: ${spec.fontWeight};`,
        ];
    });
}

/**
 * The layout tokens (§1.2, §1.3; blueprint A8), all from `layout.ts`:
 *
 *  - `--breakpoint-medium` (600) and `--breakpoint-nav` (840): the viewport classes, as `medium:` and `nav:`. `medium`
 *    exists for the gutter step, because Tailwind's own `md` is 768 and the spec's gutter widens at 600.
 *  - `--container-regular` / `--container-wide`: the `@regular/main:` and `@wide/main:` thresholds (600, 960).
 *  - `--pinned-bar-height`: the pinned back bar's height (56), and `--pinned-bar-block`: that plus the notch's inset, which
 *    the bar, `<main>`'s top padding and `scroll-padding-top` all read.
 *  - `--snackbar-message-basis`: the room the snackbar's message asks for beside Undo (192), as `flex-[1_1_var(...)]`.
 *  - `--snackbar-max-width`: the most the snackbar is wide (576), as `max-w-[var(...)]`.
 *  - `--container-reading` / `-list` / `-detail` / `-page`: the content widths, as `max-w-*`. ⚠️ The widest is `page`,
 *    not `wide`: the namespace is shared with the container variants (see `layout.ts`).
 */
function layoutDeclarations(): readonly string[] {
    return [
        `    --breakpoint-medium: ${pxToRemUnit(viewportThreshold.medium)};`,
        `    --breakpoint-nav: ${pxToRemUnit(viewportThreshold.expanded)};`,
        ...Object.entries({ ...containerThreshold, ...contentWidth }).map(
            ([name, px]) => `    --container-${name}: ${pxToRemUnit(px)};`,
        ),
        // Not a Tailwind namespace: a plain custom property, read through `var()` by the pinned bar, `<main>`'s top
        // padding and `scroll-padding-top` (`PINNED_BAR_HEIGHT` is the same number).
        `    --pinned-bar-height: ${pxToRemUnit(pinnedBarHeight)};`,
        // The bar AS RENDERED: its height plus the notch's inset where the viewport covers it. Declared once, here.
        '    --pinned-bar-block: calc(var(--pinned-bar-height) + env(safe-area-inset-top));',
        // The room the snackbar's message asks for beside Undo (`snackbarMessageBasis` is the same number on native).
        `    --snackbar-message-basis: ${pxToRemUnit(snackbarMessageBasis)};`,
        // The most the snackbar is wide (`snackbarMaxWidth` is the same number on native).
        `    --snackbar-max-width: ${pxToRemUnit(snackbarMaxWidth)};`,
    ];
}

/**
 * The floating create button's room (`createFab/createFabPolicy.ts`), as two plain custom properties, not a Tailwind
 * namespace:
 *
 *  - `--fab-bottom-margin`: how far above the bottom chrome the button rests (`FAB_BOTTOM_MARGIN_PX`).
 *  - `--fab-reserved-bottom`: the room a page the button covers leaves at its foot, the button's height, that margin and
 *    16 (`FAB_RESERVED_BOTTOM_PX`, designer ruling 2026-11-01). `<main>`'s foot, the document's `scroll-padding-bottom`
 *    and "Back to top" read it, so the web and native cannot disagree. No safe-area inset: every use adds it to
 *    `--bottom-chrome`, the tab bar's height, which already holds the inset.
 */
function fabDeclarations(): readonly string[] {
    return [
        `    --fab-bottom-margin: ${pxToRemUnit(FAB_BOTTOM_MARGIN_PX)};`,
        `    --fab-reserved-bottom: ${pxToRemUnit(FAB_RESERVED_BOTTOM_PX)};`,
    ];
}

/**
 * The web floating button below `FAB_FLOATS_FROM_HEIGHT_PX` of viewport height (designer ruling 2026-11-02), generated
 * from that one constant:
 *
 *  - the `fab-floats` variant, which the button's classes put on everything that makes it float (`fab-floats:fixed`), so
 *    a shorter viewport leaves it an inline control in the page header;
 *  - a media rule that sets `--fab-reserved-bottom` to nothing there, after the theme has declared it. `<main>`'s foot,
 *    the document's `scroll-padding-bottom` and "Back to top" all read that property, so they follow with no rule of
 *    their own. Plain CSS, not `@theme`: a theme variable cannot be redefined inside a media query.
 */
function fabShortViewportRules(): readonly string[] {
    const from = `${String(FAB_FLOATS_FROM_HEIGHT_PX)}px`;

    return [
        `@custom-variant fab-floats (@media (height >= ${from}));`,
        '',
        `@media (height < ${from}) {`,
        '    :root {',
        '        --fab-reserved-bottom: 0px;',
        '    }',
        '}',
    ];
}

/**
 * Each surface's press fill as `--color-press-<tone>` (`surfaceTone.ts`): the surface with the theme's ink laid over it,
 * derived there from the same table native reads, so the two platforms cannot disagree. Not a colour ROLE (a designer
 * does not choose a press), so it is emitted beside the roles, not as one of them. Pure.
 *
 * @param scheme - Which theme's press fills.
 */
function pressDeclarations(scheme: 'light' | 'dark'): readonly string[] {
    const press = pressFillsOf(scheme === 'light' ? role : roleDark, scheme);

    return SURFACE_TONE_NAMES.map((tone) => `    ${pressVarOf(tone)}: ${press[tone]};`);
}

/**
 * Each surface's chip fill and chip press as `--color-chip-fill-<tone>` and `--color-chip-press-<tone>`
 * (`surfaceTone.ts`, `componentFixes.md` §10b): a chip's fill is chosen per theme (on `paperRaised` it is `paper` in dark,
 * where `paperRaised` is `surfaceMuted`), so each tone states its own and the surface class points at it. Pure.
 *
 * @param scheme - Which theme's chip fills.
 */
function chipDeclarations(scheme: 'light' | 'dark'): readonly string[] {
    const colors = scheme === 'light' ? role : roleDark;
    const press = pressFillsOf(colors, scheme);

    return SURFACE_TONE_NAMES.flatMap((tone) => [
        `    ${chipFillVarOf(tone)}: ${colors[chipFillRoleOf(tone, scheme)]};`,
        `    ${chipPressVarOf(tone)}: ${press[chipPressToneOf(tone, scheme)]};`,
    ]);
}

/**
 * The difficulty badge's pairs as `--color-difficulty-{level}-fill` and `-ink` (`buildSpec.md` §1.4): the same tones
 * native reads from `difficultyTone`/`difficultyToneDark`, so the two platforms cannot disagree on them. Pure.
 *
 * @param tones - The light or the dark tones.
 * @returns One declaration per level and part.
 */
function difficultyDeclarations(tones: Readonly<Record<Difficulty, Tone>>): readonly string[] {
    return Object.entries(tones).flatMap(([level, tone]) => [
        `    --color-difficulty-${level}-fill: ${tone.fill};`,
        `    --color-difficulty-${level}-ink: ${tone.text};`,
    ]);
}

/** One `--{name}: {value};` declaration per public-page token, its key being the whole name. Pure. */
function publicPageDeclarations(tokens: PublicPageTokens): readonly string[] {
    return Object.entries(tokens).map(([name, value]) => `    --${name}: ${String(value)};`);
}

/**
 * The dark theme (`docs/design/uiOverhaul/darkTheme.md` §6): one `prefers-color-scheme: dark` override of the same
 * custom properties the `@theme` block declares — every role from `roleDark`, the semantic names that follow them,
 * the PRO chip, the cover tints and the canvas wash — then `color-scheme: light dark` so form controls and scrollbars follow. Unlayered `:root` rules beat
 * Tailwind's `@layer theme` declarations, and every role utility reads `var(--color-*)`, so this block IS the theme
 * switch; no component carries a `dark:` variant. Pure.
 */
function darkThemeLines(): readonly string[] {
    return [
        '',
        '@media (prefers-color-scheme: dark) {',
        '    :root {',
        ...declarations('color', roleDark).map((line) => `    ${line}`),
        ...pressDeclarations('dark').map((line) => `    ${line}`),
        ...chipDeclarations('dark').map((line) => `    ${line}`),
        ...declarations('color', semanticDark).map((line) => `    ${line}`),
        ...declarations('color-pro', { fill: proToneDark.fill, ink: proToneDark.text }).map((line) => `    ${line}`),
        ...declarations('color-cover', coverTintDark).map((line) => `    ${line}`),
        ...difficultyDeclarations(difficultyToneDark).map((line) => `    ${line}`),
        `        --background-image-hero: ${gradientCss(heroDark)};`,
        `        --color-bar: ${barMaterial.dark};`,
        ...publicPageDeclarations(publicPageDark).map((line) => `    ${line}`),
        '    }',
        '}',
        '',
        ':root {',
        '    color-scheme: light dark;',
        '}',
    ];
}

/**
 * Compose the full Tailwind v4 `theme.css` contents. Pure — the same tokens always yield the same string.
 *
 * @returns The stylesheet text, newline-terminated, ready to write to `dist/theme.css`.
 */
export function themeCss(): string {
    const lines: string[] = [
        '@import "tailwindcss";',
        '',
        '@theme {',
        ...declarations('color', palette),
        ...declarations('color', semantic),
        ...declarations('font', fonts),
        // `--text-*` / `--leading-*` are Tailwind v4's namespaces for font size and line height. They were
        // once emitted as `--font-size-*` / `--line-height-*` — spellings that match the SOURCE VARIABLE's
        // name but no namespace at all — so `text-body-sm`, `text-display-md` and friends
        // generated NO rule and every one of their 324 call sites silently inherited the parent's size. The
        // whole DS type ramp had never reached the browser. See `__integration__/tailwindTheme` in the web
        // app, which compiles this artifact and asserts what a utility resolves to.
        ...declarations('text', fontSizes),
        ...declarations('font-weight', fontWeights),
        ...declarations('radius', radius, false),
        ...declarations('shadow', shadows, false),
        // Appended LAST so every pre-existing declaration keeps its exact position in the artifact.
        ...canvasGradientDeclarations(),
        // The overhaul's roles and layout (§1.2-§1.5), appended after everything above for the same reason.
        ...declarations('color', role),
        ...pressDeclarations('light'),
        ...chipDeclarations('light'),
        ...typeRoleDeclarations(),
        ...layoutDeclarations(),
        ...declarations('color-cover', coverTint),
        ...declarations('color-pro', { fill: proTone.fill, ink: proTone.text }),
        ...difficultyDeclarations(difficultyTone),
        // The level-2 bar material (slice 3), appended last for the same reason.
        `    --color-bar: ${barMaterial.light};`,
        // The animation tokens (`tokens/motion.ts`), appended last for the same reason.
        ...motionThemeDeclarations(),
        // The floating create button's room, appended last for the same reason.
        ...fabDeclarations(),
        // The public page's ground, sea and header (003A-DATASOURCES2), appended last for the same reason.
        ...publicPageDeclarations(publicPage),
        '}',
        '',
        ...fabShortViewportRules(),
        '',
        `@custom-variant alarm-two-column (@media (orientation: landscape) and (height < ${String(ALARM_SHORT_BELOW_REM)}rem) and (min-width: ${String(ALARM_TWO_COLUMN_MIN_WIDTH_PX)}px));`,
        `@custom-variant alarm-short (@media (height < ${String(ALARM_SHORT_BELOW_REM)}rem));`,
        '',
        ...motionKeyframes(),
        ...darkThemeLines(),
    ];

    return lines.join('\n') + '\n';
}
