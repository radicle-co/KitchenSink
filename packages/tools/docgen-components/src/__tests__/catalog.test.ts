/**
 * The CROSS-PLATFORM assembly — the decision that a `.tsx` / `.native.tsx` pair is ONE component with two
 * implementations, and the drift detector that keeps that claim honest.
 */
import { describe, expect, it } from 'vitest';

import { buildEntries } from '../catalog.js';
import type { ComponentGroup } from '../config.js';
import { DocgenError } from '../errors.js';
import { makeImplementation, makeProp } from '../__fixtures__/implementation.js';

const GROUP: ComponentGroup = {
    id: 'design-system',
    title: 'Design system',
    packageName: '@commise/ui',
    packageDir: 'packages/apps/commise/ui',
    sourceRoots: ['packages/apps/commise/ui/src'],
    layer: 'design-system',
    platforms: ['web', 'native'],
};

const webLeaf = makeImplementation();
const nativeLeaf = makeImplementation({
    platform: 'native',
    sourcePath: 'packages/apps/commise/ui/src/button/Button.native.tsx',
    description: 'The native button.',
});

describe('buildEntries', () => {
    it('pairs the two leaves of one component into a single entry', () => {
        const [entry] = buildEntries(GROUP, [nativeLeaf, webLeaf]);

        expect(entry?.id).toBe('design-system/button/Button');
        expect(entry?.crossPlatform).toBe(true);
        expect(entry?.platforms).toEqual(['web', 'native']);
        expect(entry?.implementations).toHaveLength(2);
    });

    // The leaves genuinely differ, and flattening them would document half the system while looking complete.
    it('keeps each leaf whole, with its own description', () => {
        const [entry] = buildEntries(GROUP, [nativeLeaf, webLeaf]);

        expect(entry?.implementations.map((leaf) => leaf.description)).toEqual(['The button.', 'The native button.']);
    });

    it('orders web before native regardless of discovery order', () => {
        const [fromNative] = buildEntries(GROUP, [nativeLeaf, webLeaf]);
        const [fromWeb] = buildEntries(GROUP, [webLeaf, nativeLeaf]);

        expect(fromNative?.implementations.map((leaf) => leaf.platform)).toEqual(['web', 'native']);
        expect(fromWeb?.implementations.map((leaf) => leaf.platform)).toEqual(['web', 'native']);
    });

    // Two components of the same name in different features are different components.
    it('does not pair same-named components from different directories', () => {
        const other = makeImplementation({
            platform: 'native',
            dir: 'packages/apps/commise/ui/src/surface',
            sourcePath: 'packages/apps/commise/ui/src/surface/Button.native.tsx',
        });
        const entries = buildEntries(GROUP, [webLeaf, other]);

        expect(entries).toHaveLength(2);
        expect(entries.map((entry) => entry.id)).toEqual([
            'design-system/button/Button',
            'design-system/surface/Button',
        ]);
    });

    it('flags a pair whose leaves declare different prop names', () => {
        const diverged = makeImplementation({
            platform: 'native',
            sourcePath: 'packages/apps/commise/ui/src/button/Button.native.tsx',
            props: [makeProp(), makeProp({ name: 'onPress' })],
        });

        expect(buildEntries(GROUP, [webLeaf, diverged])[0]?.propsDiverge).toBe(true);
    });

    // Names, not types: the two leaves legitimately type `onPress` differently, and calling that drift would
    // make the signal fire on every cross-platform component in the repository.
    it('does not flag a pair whose shared props are typed differently per platform', () => {
        const nativeTyped = makeImplementation({
            platform: 'native',
            sourcePath: 'packages/apps/commise/ui/src/button/Button.native.tsx',
            props: [makeProp({ type: '(event: GestureResponderEvent) => void' })],
        });

        expect(buildEntries(GROUP, [webLeaf, nativeTyped])[0]?.propsDiverge).toBe(false);
    });

    it('never reports divergence for a component with a single leaf', () => {
        expect(buildEntries(GROUP, [webLeaf])[0]?.propsDiverge).toBe(false);
    });

    it('collects @pattern tags from every leaf', () => {
        const tagged = makeImplementation({
            platform: 'native',
            sourcePath: 'packages/apps/commise/ui/src/button/Button.native.tsx',
            moduleTags: [{ name: 'pattern', text: 'Adapter' }],
        });
        const [entry] = buildEntries(GROUP, [webLeaf, tagged]);

        expect(entry?.patterns).toEqual(['Adapter']);
    });

    // TEST-CHANGE (KINDS): the entry no longer carries a kind, and the leaves are NOT OR-merged. A web leaf must
    // never gain a kind (and with it a permission) through its native twin, so each leaf keeps its own.
    it('keeps each leaf its own kind and gives the entry none', () => {
        const orchestrating = makeImplementation({
            platform: 'native',
            sourcePath: 'packages/apps/commise/ui/src/button/Button.native.tsx',
            kind: 'orchestration',
        });
        const undeclared = makeImplementation({ kind: null });
        const entries = buildEntries(GROUP, [undeclared, orchestrating]);

        expect(entries).toHaveLength(1);

        const [entry] = entries;

        expect(entry.implementations.map((leaf) => leaf.kind)).toEqual([null, 'orchestration']);
        expect(entry).not.toHaveProperty('kind');
    });

    it('drops the shared `src/` prefix from the id but keeps the path within the package', () => {
        const nested = makeImplementation({
            dir: 'packages/apps/commise/ui/src/surface/glass',
            sourcePath: 'packages/apps/commise/ui/src/surface/glass/GlassCard.tsx',
            name: 'GlassCard',
        });

        expect(buildEntries(GROUP, [nested])[0]?.id).toBe('design-system/surface/glass/GlassCard');
    });

    it('reports a component as undocumented only when NEITHER leaf carries any documentation', () => {
        const bare = makeImplementation({ moduleDoc: '', description: '' });
        const halfDocumented = makeImplementation({
            platform: 'native',
            sourcePath: 'packages/apps/commise/ui/src/button/Button.native.tsx',
            moduleDoc: '',
            description: '',
        });

        expect(buildEntries(GROUP, [bare])[0]?.documented).toBe(false);
        expect(buildEntries(GROUP, [webLeaf, halfDocumented])[0]?.documented).toBe(true);
    });
    // One suffix-less file can serve both platforms: its imports resolve per platform, so it has no twin to pair with.
    // The docblock says so with `@platform shared` (docs are read, never inferred from code shape), and the entry then
    // lists both platforms rather than reading as a web-only singleton.
    describe('a shared leaf', () => {
        const shared = makeImplementation({
            name: 'Sheet',
            sourcePath: 'packages/apps/commise/ui/src/button/Sheet.tsx',
            moduleTags: [{ name: 'platform', text: 'shared' }],
        });

        it('serves both platforms from its one leaf', () => {
            const [entry] = buildEntries(GROUP, [shared]);

            expect(entry?.platforms).toEqual(['web', 'native']);
            expect(entry?.crossPlatform).toBe(true);
            expect(entry?.implementations).toHaveLength(1);
        });

        it('reads the tag from the component docblock as well as the module docblock', () => {
            const tagged = makeImplementation({ moduleTags: [], tags: [{ name: 'platform', text: 'shared' }] });

            expect(buildEntries(GROUP, [tagged])[0]?.platforms).toEqual(['web', 'native']);
        });

        // The docblock parser ends a tag only at the next tag, so prose written after `@platform shared` rides in its
        // text and leaves the description. The whole text must be `shared`, so that prose is refused, never swallowed.
        it('accepts `shared` alone, even with surrounding whitespace', () => {
            const spaced = makeImplementation({ moduleTags: [{ name: 'platform', text: ' shared\n' }] });

            expect(buildEntries(GROUP, [spaced])[0]?.platforms).toEqual(['web', 'native']);
        });

        it('refuses prose after the tag, naming the file and saying to write the tag last', () => {
            const prose = makeImplementation({
                moduleTags: [{ name: 'platform', text: 'shared\n\nPresentational: props → JSX.' }],
            });

            expect(() => buildEntries(GROUP, [prose])).toThrow(DocgenError);
            expect(() => buildEntries(GROUP, [prose])).toThrow(prose.sourcePath);
            expect(() => buildEntries(GROUP, [prose])).toThrow('write the tag last');
        });

        it('does not diverge on props, because there is nothing to compare against', () => {
            expect(buildEntries(GROUP, [shared])[0]?.propsDiverge).toBe(false);
        });

        it('leaves a leaf with no @platform tag a web-only singleton', () => {
            expect(buildEntries(GROUP, [webLeaf])[0]?.platforms).toEqual(['web']);
        });

        // Parse, do not validate: the value set is closed, so a typo is a failure and never a silently ignored tag.
        it.each([
            ['web', '"web"'],
            ['sharde', '"sharde"'],
            ['', '""'],
        ])('refuses the unknown @platform value %j, naming the file and the value', (text, quoted) => {
            const bad = makeImplementation({ moduleTags: [{ name: 'platform', text }] });

            expect(() => buildEntries(GROUP, [bad])).toThrow(DocgenError);
            expect(() => buildEntries(GROUP, [bad])).toThrow(bad.sourcePath);
            expect(() => buildEntries(GROUP, [bad])).toThrow(quoted);
        });

        // The result must not depend on file order: the shared leaf sits first and the typo after it, which a
        // first-match shortcut would never read.
        it('refuses a typo on a leaf listed after the shared leaf', () => {
            const claimsShared = makeImplementation({ moduleTags: [{ name: 'platform', text: 'shared' }] });
            const typo = makeImplementation({
                platform: 'native',
                sourcePath: 'packages/apps/commise/ui/src/button/Button.native.tsx',
                moduleTags: [{ name: 'platform', text: 'sharde' }],
            });

            expect(() => buildEntries(GROUP, [claimsShared, typo])).toThrow(
                'packages/apps/commise/ui/src/button/Button.native.tsx: unknown @platform value "sharde"',
            );
        });

        // A group that ships to one platform has nothing for `shared` to span, so the claim is a mistake.
        it('refuses a shared leaf in a group that ships to one platform', () => {
            const webOnly: ComponentGroup = { ...GROUP, platforms: ['web'] };

            expect(() => buildEntries(webOnly, [shared])).toThrow(
                'packages/apps/commise/ui/src/button/Sheet.tsx: declares @platform shared ' +
                    'but its group ships to web only',
            );
        });

        // The claim is one the generator can disprove: a native twin beside it means the file is not shared.
        it('refuses a shared leaf that has a .native twin in its own entry', () => {
            const twin = makeImplementation({
                platform: 'native',
                sourcePath: 'packages/apps/commise/ui/src/button/Button.native.tsx',
            });
            const claimsShared = makeImplementation({ moduleTags: [{ name: 'platform', text: 'shared' }] });

            expect(() => buildEntries(GROUP, [claimsShared, twin])).toThrow(DocgenError);
            expect(() => buildEntries(GROUP, [claimsShared, twin])).toThrow(claimsShared.sourcePath);
        });
    });
});
