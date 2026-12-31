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
 * @returns {string[]} package-relative project paths; a bare `tsc` counts as tsconfig.json; no script, or a value
 * that is not a string, gives [].
 */
export const typecheckProjects = (script) =>
    typeof script !== 'string'
        ? []
        : script
              .split(/&&|;/)
              .map((segment) => segment.trim())
              .filter((segment) => /^(?:npx\s+)?tsc(?=\s|$)/.test(segment))
              .map((segment) => {
                  if (/\s(?:-b|--build)\b/.test(segment)) {
                      throw new Error(`typecheck uses tsc build mode, which names no single project: ${segment}`);
                  }
                  return /(?:^|\s)(?:-p|--project)(?:\s+|=)(\S+)/.exec(segment)?.[1] ?? 'tsconfig.json';
              });

/**
 * How the overlay lints one package: which projects give it type information, which of them are missing, and the mode line.
 *
 * @param {string | undefined} script - the package.json `typecheck` script.
 * @param {(project: string) => boolean} exists - whether a package-relative project file exists.
 * @returns {{ projects: string[], missing: string[], typeAware: boolean, mode: string }} `projects` is empty when the
 * package has no typecheck project, and then the overlay falls back to its project service (tsconfig.json only).
 */
export const overlayPlan = (script, exists) => {
    const projects = typecheckProjects(script);
    const typeAware = projects.length > 0 || exists('tsconfig.json');
    const mode = !typeAware
        ? 'syntactic (no tsconfig.json)'
        : projects.length > 0
          ? `type-aware (${projects.join(', ')})`
          : 'type-aware (no typecheck project: project service, tsconfig.json only)';
    return { projects, missing: projects.filter((project) => !exists(project)), typeAware, mode };
};
