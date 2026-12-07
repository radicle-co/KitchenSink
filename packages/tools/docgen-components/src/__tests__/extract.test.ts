/**
 * The EXTRACTION tier, driven against real `.tsx` fixtures rather than string literals — the thing under test
 * is a TypeScript program's reading of source files, and a string fixture would not exercise the type
 * checker, the JSX parse, or the cross-file prop contract that `Badge.tsx` and `Badge.native.tsx` share.
 *
 * Each fixture pins a shape that has a KNOWN way of going wrong:
 *  - `Badge` — the cross-platform pair whose two leaves must both be seen, with the contract they share.
 *  - `Undocumented` — no docblock anywhere, which must be REPORTED as empty rather than omitted.
 *  - `DataTable` — a generic component with a union and a nested readonly object, where a naive extractor
 *    degrades every prop to `any`.
 *  - `IconGlyph` — props that EXTEND React's `SVGProps`, where an unfiltered extractor buries the one real
 *    prop under ~250 inherited DOM props.
 *  - `NoProps` — a propless, undocumented default export, which `react-docgen-typescript` drops entirely.
 *  - `NoJsxDefault` — the single default export of a file with no JSX of its own (a route segment returning an
 *    element factory's tree); `badgeElement` — that factory, a lowercase export that names no component.
 *  - `Orchestrator` — a ref, a boolean prop selecting between two rendered subtrees, an undocumented prop.
 *  - `Diverged` / `Orphan` — the two cross-platform failures §14 cares about: leaves whose contracts have
 *    drifted apart, and a leaf with no sibling at all.
 */
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { ComponentKindTagError } from '../classify.js';
import { REPO_ROOT } from '../config.js';
import { exportsAComponentName, extractImplementations, loadCompilerOptions } from '../extract.js';
import type { ComponentImplementation } from '../model.js';

// Every `extractFixtures` call builds a TypeScript program, which outlasts the 5 s default on a loaded CI runner.
vi.setConfig({ testTimeout: 30_000 });

const PACKAGE_DIR = join(import.meta.dirname, '..', '..');
const FIXTURE_DIR = join(import.meta.dirname, '..', '__fixtures__', 'components');

const fixture = (name: string): string => join(FIXTURE_DIR, name);

const FIXTURE_FILES = [
    fixture('Badge.tsx'),
    fixture('Badge.native.tsx'),
    fixture('DataTable.tsx'),
    fixture('Diverged.tsx'),
    fixture('Diverged.native.tsx'),
    fixture('IconGlyph.tsx'),
    fixture('NoProps.tsx'),
    fixture('NoJsxDefault.tsx'),
    fixture('badgeElement.tsx'),
    fixture('Orchestrator.tsx'),
    fixture('Orphan.native.tsx'),
    fixture('StyledSurface.native.tsx'),
    fixture('ForeignStyled.native.tsx'),
    fixture('Undocumented.tsx'),
];

const extracted: readonly ComponentImplementation[] = extractImplementations({
    repoRoot: REPO_ROOT,
    packageDir: PACKAGE_DIR,
    compilerOptions: loadCompilerOptions(PACKAGE_DIR),
    files: FIXTURE_FILES,
});

/** Extract a few fixtures on their own, so a fixture that must be refused cannot fail the shared extraction. */
function extractFixtures(names: readonly string[]): readonly ComponentImplementation[] {
    return extractImplementations({
        repoRoot: REPO_ROOT,
        packageDir: PACKAGE_DIR,
        compilerOptions: loadCompilerOptions(PACKAGE_DIR),
        files: names.map(fixture),
    });
}

/** What extracting one fixture throws, or `undefined` when it extracts cleanly. */
function refusalOf(name: string): unknown {
    try {
        extractFixtures([name]);
    } catch (error) {
        return error;
    }

    return undefined;
}

/** Find one implementation by component name and platform, failing loudly rather than returning undefined. */
function one(name: string, platform: 'web' | 'native'): ComponentImplementation {
    const found = extracted.filter((item) => item.name === name && item.platform === platform);
    expect(found, `expected exactly one ${platform} ${name}`).toHaveLength(1);

    return found[0] as ComponentImplementation;
}

describe('extractImplementations', () => {
    it('finds every fixture component, including the zero-prop default export the library cannot see', () => {
        expect(extracted.map((item) => `${item.name}:${item.platform}`).sort()).toEqual([
            'Badge:native',
            'Badge:web',
            'BangSurface:native',
            'BareSurface:native',
            'CastSurface:native',
            'DataTable:web',
            'Diverged:native',
            'Diverged:web',
            'IconGlyph:web',
            'NoJsxDefault:web',
            'NoProps:web',
            'Orchestrator:web',
            'Orphan:native',
            'SatisfiedSurface:native',
            'StyledSurface:native',
            'Undocumented:web',
        ]);
    });

    // ADR-0080: a Tamagui `styled(…)` export is how the design system defines a component, and its declaration holds no
    // JSX, so the catalogue must recognise it by the call. Only Tamagui's `styled` counts, and only a component name.
    it('keeps an exported Tamagui styled() const, which has no JSX, with the doc on its statement', () => {
        const surface = one('StyledSurface', 'native');

        expect(surface.exportKind).toBe('named');
        expect(surface.description).toBe('A styled surface.');
        expect(surface.tags).toContainEqual({ name: 'pattern', text: 'Adapter over a Tamagui View' });
    });

    it('keeps an undocumented styled() const, which the props library drops, by the compiler’s own reading', () => {
        const bare = one('BareSurface', 'native');

        expect(bare.detectedBy).toBe('compiler-fallback');
        expect(bare.description).toBe('');
    });

    it('does not take a lowercase styled binding, or a styled() that is not Tamagui’s, for a component', () => {
        expect(extracted.map((item) => item.name)).not.toContain('surfaceStyle');
        expect(extracted.map((item) => item.name)).not.toContain('ForeignBox');
    });

    it('reports the platform from the file suffix, never from the directory', () => {
        expect(one('Badge', 'native').sourcePath).toMatch(/Badge\.native\.tsx$/);
        expect(one('Badge', 'web').sourcePath).toMatch(/Badge\.tsx$/);
    });

    it('emits repo-relative source paths, so the artifact is portable between checkouts', () => {
        expect(one('Badge', 'web').sourcePath).toBe(
            'packages/tools/docgen-components/src/__fixtures__/components/Badge.tsx',
        );
    });

    it("carries the component's own JSDoc summary", () => {
        expect(one('Badge', 'web').description).toBe('The fixture badge — web leaf.');
    });

    it('carries the module docblock and its tags, which the props library does not expose', () => {
        const badge = one('Badge', 'web');
        expect(badge.moduleDoc).toContain('A pure render chip');
        expect(badge.moduleTags).toContainEqual({ name: 'pattern', text: 'Value Object' });
        expect(badge.moduleTags.some((tag) => tag.name === 'module')).toBe(true);
    });

    it('reads the shared cross-platform contract on BOTH leaves, with types, defaults and descriptions', () => {
        for (const platform of ['web', 'native'] as const) {
            const props = one('Badge', platform).props;
            expect(props.map((prop) => prop.name).sort()).toEqual(['children', 'compact', 'tone']);

            const tone = props.find((prop) => prop.name === 'tone');
            expect(tone?.required).toBe(false);
            expect(tone?.defaultValue).toBe('neutral');
            expect(tone?.description).toBe('Visual tier. Defaults to `neutral`.');
            expect(tone?.typeDetail).toEqual(['"neutral"', '"success"', '"warning"']);

            const children = props.find((prop) => prop.name === 'children');
            expect(children?.required).toBe(true);
            expect(children?.type).toBe('ReactNode');
        }
    });

    it('names the file a prop is DECLARED in, so a shared contract is traceable to its own module', () => {
        const tone = one('Badge', 'web').props.find((prop) => prop.name === 'tone');
        expect(tone?.declaredIn).toBe('packages/tools/docgen-components/src/__fixtures__/components/badgeProps.ts');
    });

    it('resolves generic and union props to their real types rather than degrading them to any', () => {
        const props = one('DataTable', 'web').props;
        expect(props.map((prop) => prop.name).sort()).toEqual(['columns', 'empty', 'onSortChange', 'rows', 'sort']);
        expect(props.every((prop) => prop.type !== 'any')).toBe(true);
        expect(props.find((prop) => prop.name === 'columns')?.type).toBe('readonly DataTableColumn<TRow>[]');
        expect(props.find((prop) => prop.name === 'onSortChange')?.type).toBe('((next: DataTableSort) => void)');
    });

    // React's own props are React's documentation. Without the filter this ONE component contributes ~250
    // inherited DOM props and its own contract is unreadable — measured at 640 -> 1,127 props across
    // `@commise/features-recipes`, the majority `ReactEventHandler<SVGSVGElement>`.
    it("documents a component's OWN props, not the React element props its type extends", () => {
        const props = one('IconGlyph', 'web').props;

        expect(props.map((prop) => prop.name)).toEqual(['glyph']);
        expect(props[0]?.typeDetail).toEqual(['"check"', '"plus"']);
    });

    it('records a component with no documentation as empty strings, and never drops it', () => {
        const undocumented = one('Undocumented', 'web');
        expect(undocumented.description).toBe('');
        expect(undocumented.moduleDoc).toBe('');
        expect(undocumented.props.map((prop) => prop.description)).toEqual(['', '']);
    });

    it('keeps the propless, undocumented default export the library drops entirely', () => {
        const noProps = one('NoProps', 'web');
        expect(noProps.props).toEqual([]);
        expect(noProps.exportKind).toBe('default');
        expect(noProps.detectedBy).toBe('compiler-fallback');
        expect(noProps.description).toBe('');
        expect(noProps.moduleDoc).toContain('a zero-prop default export with NO JSDoc of its own');
    });

    /**
     * A route segment's default export may have no JSX of its own (it returns an element factory's tree), and the
     * framework still renders it as a component. Measured over the tree on 2026-10-09: dropping the "the file holds
     * JSX" condition from this signal documents exactly ONE more leaf, `[locale]/layout.tsx`'s `LocaleLayout`.
     */
    it('keeps the single default export of a file with no JSX of its own', () => {
        expect(one('NoJsxDefault', 'web').exportKind).toBe('default');
    });

    it('records how a component was detected, so the library gap is visible rather than silent', () => {
        expect(one('Badge', 'web').detectedBy).toBe('react-docgen-typescript');
        expect(one('Badge', 'web').exportKind).toBe('named');
    });

    it('reports the ref APIs a module reaches for — refs are near-forbidden', () => {
        expect(one('Orchestrator', 'web').usesRefApi).toEqual(['useRef']);
        expect(one('Badge', 'web').usesRefApi).toEqual([]);
    });

    it('reports a boolean prop that selects between two rendered subtrees, and only that prop', () => {
        expect(one('Orchestrator', 'web').booleanPropsSelectingSubtree).toEqual(['compactMode']);
        expect(one('Badge', 'web').booleanPropsSelectingSubtree).toEqual([]);
    });

    // TEST-CHANGE (KINDS): the kind is READ from the component's own `@componentKind` tag, never from prose.
    it('reads each leaf kind from its own @componentKind tag and answers null when there is none', () => {
        expect(one('Badge', 'web').kind).toBe('render');
        expect(one('Badge', 'native').kind).toBe('render');
        expect(one('Orchestrator', 'web').kind).toBe('orchestration');
        expect(one('Undocumented', 'web').kind).toBeNull();
        expect(one('NoProps', 'web').kind).toBeNull();
    });

    it('does not read the kind from a prose layer word', () => {
        expect(one('NoJsxDefault', 'web').moduleDoc).toContain('Render.');
        expect(one('NoJsxDefault', 'web').kind).toBeNull();
    });

    // A styled() binding has no body to hold state, fetch or choose children: render by construction (RK-2).
    it('makes a Tamagui styled() binding render without a tag', () => {
        expect(one('StyledSurface', 'native').kind).toBe('render');
        expect(one('BareSurface', 'native').kind).toBe('render');
    });

    it('reads the kind tag when it sits beside `@platform shared` as the last tags of the block', () => {
        const leaves = extractFixtures(['SharedKind.tsx']);

        expect(leaves).toHaveLength(1);

        const [leaf] = leaves;

        expect(leaf.kind).toBe('render');
    });

    it('refuses an unknown kind value, naming the file', () => {
        expect(() => extractFixtures(['BadKind.tsx'])).toThrow(/BadKind\.tsx.*presentational/su);
    });

    // Each fixture is extracted once: the error is caught, then its class and message are asserted.
    it('refuses two kind tags in one block, naming the file', () => {
        const error = refusalOf('TwoKindTags.tsx');

        expect(error).toBeInstanceOf(ComponentKindTagError);
        expect(String(error)).toMatch(/TwoKindTags\.tsx.*one tag/su);
    });

    it('refuses prose after the kind value, naming the file', () => {
        const error = refusalOf('KindWithProse.tsx');

        expect(error).toBeInstanceOf(ComponentKindTagError);
        expect(String(error)).toMatch(/KindWithProse\.tsx.*nothing after/su);
    });

    it('keeps each component its own kind when one file declares two', () => {
        const leaves = extractFixtures(['TwoKindsOneFile.tsx']);

        expect(leaves.map((leaf) => [leaf.name, leaf.kind])).toEqual([
            ['DecidesRow', 'orchestration'],
            ['DrawsRow', 'render'],
        ]);
    });

    it('refuses a kind tag in the module docblock', () => {
        expect(() => extractFixtures(['ModuleKind.tsx'])).toThrow(/ModuleKind\.tsx.*module docblock/su);
    });
});

/**
 * Which `.tsx` files the per-file coverage guard asks for a component (`tests/generatedOutput.integration.test.ts`): a
 * file that exports a component-named binding, or a default export. An element factory (`badgeElement`,
 * `web/src/app/appDocument.tsx`, `mobile/src/navigation/tasks.tsx`) names none, so it is not asked for one.
 */
describe('exportsAComponentName', () => {
    it.each([
        { file: 'Badge.tsx', names: true, why: 'a named component' },
        { file: 'NoProps.tsx', names: true, why: 'a default export' },
        { file: 'NoJsxDefault.tsx', names: true, why: 'a default export with no JSX of its own' },
        { file: 'ClassBoundary.tsx', names: true, why: 'an exported class component' },
        { file: 'badgeElement.tsx', names: false, why: 'an element factory names no component' },
    ])('$file: $names ($why)', ({ file, names }) => {
        expect(exportsAComponentName(fixture(file))).toBe(names);
    });
});
