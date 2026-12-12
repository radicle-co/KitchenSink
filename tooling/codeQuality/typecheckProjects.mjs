// The tsconfig projects a package's `typecheck` script compiles, in invocation order. The overlay gives type information to
// exactly these, because a project service finds only files named tsconfig.json and so misses tsconfig.scripts.json and
// tsconfig.fit.json. Same rule as repoGuards' staticAnalysisCoverage.test.ts, which reads the same script.

/**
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
