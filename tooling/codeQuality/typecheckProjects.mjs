/**
 * The tsconfig projects a package's `typecheck` script actually compiles, in invocation order.
 *
 * Read off the SCRIPT rather than off the directory listing, because a `tsconfig.json` that no script names
 * checks nothing: several packages carry an `infra/tsconfig.json` that only a second `tsc` invocation reaches, and one
 * (`tsconfig.build.json`) exists precisely so the emit can be NARROWER than the check. The overlay gives type information
 * to exactly these projects (a project service finds only files named tsconfig.json, so it misses tsconfig.scripts.json
 * and tsconfig.fit.json), and the repoGuards coverage test reads the same list.
 *
 * @param {string | undefined} script - the package.json `typecheck` script.
 * @returns {string[]} package-relative project paths; a bare `tsc` counts as tsconfig.json; no script gives [].
 */
export const typecheckProjects = (script) =>
    script === undefined
        ? []
        : script
              .split(/&&|;/)
              .map((segment) => segment.trim())
              .filter((segment) => /^(?:npx\s+)?tsc\b/.test(segment))
              .map((segment) => /(?:-p|--project)\s+(\S+)/.exec(segment)?.[1] ?? 'tsconfig.json');
