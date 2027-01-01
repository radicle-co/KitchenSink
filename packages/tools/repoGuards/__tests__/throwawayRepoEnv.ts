/**
 * The environment for a process that works in a throwaway repository: the caller's, without its `GIT_*` variables,
 * which would point a child `git` at the caller's repository or index. Read at call time, so a stubbed variable is
 * seen. Pure.
 *
 * @returns The environment.
 */
export function throwawayRepoEnv(): NodeJS.ProcessEnv {
    return Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
}
