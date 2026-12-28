/**
 * The source files whose absence from the phone app's bundle shows they cannot change a flow (SELECT-R13): code under
 * the source folder of an app or a shared package. A tool or infrastructure file can change how the
 * app is built without ever being in it, so none is a candidate.
 */
export const isBundleCandidatePath = (file: string): boolean => {
    // Segments, not one pattern: two repeated groups that both take `src/` backtrack on a hostile name.
    const [packages, group, ...rest] = file.split('/');
    const app = group === 'apps' && rest[0] === 'commise';
    // The folders from the package's own on.
    const inside = app ? rest.slice(1) : rest;

    return (
        packages === 'packages' &&
        (app || group === 'shared') &&
        !inside.includes('') &&
        // After the package's own folder, and before the file itself.
        inside.slice(1, -1).includes('src') &&
        /[^/]\.[cm]?[jt]sx?$/u.test(file) &&
        !/\.d\.[cm]?ts$/u.test(file)
    );
};

/** A source every bundle of the app lists, so its absence means the map's paths are not what we read them as. */
export const APP_ENTRY = 'packages/apps/commise/mobile/App.tsx';

/**
 * Whether the bundle proves that none of the files ships. Every doubt says no: a map without the app's entry, a package
 * the map lists no source of by its repo path (so a file of it would read as absent whatever it did), and a package the
 * bundle reads built files from (`dist`), which may have been built before a file was added.
 *
 * @param files - Repo-relative source files the graph cannot place.
 * @param sources - The bundle's sources, as repo paths.
 * @returns True only when the bundle proves that none of the files ships.
 */
export function absentFromBundle(files: readonly string[], sources: readonly string[]): boolean {
    const listed = new Set(sources);

    const cleared = (file: string): boolean => {
        const [owner] = file.split('/src/');

        return (
            !listed.has(file) &&
            sources.some((source) => source.startsWith(`${owner}/src/`)) &&
            !sources.some((source) => source.startsWith(`${owner}/dist/`))
        );
    };

    return listed.has(APP_ENTRY) && files.every(cleared);
}
