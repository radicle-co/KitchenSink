/**
 * Guard the accuracy of always-on context and its progressive-disclosure links.
 * Package claims are checked against workspace manifests; the referenced guidance and ADRs must
 * exist on disk. ADR decisions live in CLAUDE.md and their own files, not duplicated in AGENTS.md.
 * Keep the package check scoped to technology sections: elsewhere, backticks often name commands
 * and config identifiers rather than dependencies.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, it, expect } from 'vitest';

// .../packages/tools/repoGuards/__tests__ → repo root is four levels up.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

const agentsMd = readFileSync(path.join(repoRoot, 'AGENTS.md'), 'utf8');
const instructionsDir = path.join(repoRoot, '.github/instructions');

/**
 * Every package name declared anywhere in the workspace — own `name` fields plus all four dependency
 * kinds, across every tracked `package.json`. This is the ground truth a tech claim is checked against.
 */
function dependencyUniverse(): Set<string> {
    const manifests = execFileSync('git', ['ls-files', '*package.json'], { cwd: repoRoot, encoding: 'utf8' })
        .trim()
        .split('\n')
        .filter((file) => file.length > 0 && !file.includes('node_modules'));

    const universe = new Set<string>();

    for (const file of manifests) {
        let manifest: Record<string, unknown>;

        try {
            manifest = JSON.parse(readFileSync(path.join(repoRoot, file), 'utf8'));
        } catch {
            continue;
        }

        if (typeof manifest['name'] === 'string') {
            universe.add(manifest['name']);
        }

        for (const kind of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
            const block = manifest[kind];

            if (block !== null && typeof block === 'object') {
                for (const dep of Object.keys(block as Record<string, unknown>)) {
                    universe.add(dep);
                }
            }
        }
    }

    return universe;
}

/**
 * Backticked tokens inside AGENTS.md's tech sections that are unambiguously npm package claims:
 * SCOPED (`@aws-sdk/client-s3`) or HYPHENATED (`expo-secure-store`). Tokens carrying a `.` or `_` are
 * config/identifier noise (`.nvmrc`, `package.json`, `db.t4g.small`, `pg_trgm`).
 *
 * KNOWN LIMITATION, stated deliberately rather than papered over: bare single-word tokens are NOT
 * checked, because nothing lexical separates a package (`pg`, `jose`, `svix`, `sharp`) from a code
 * identifier the prose legitimately backticks (`any`, `azp`, `tsvector`). An earlier revision of this
 * guard checked them and immediately produced three false positives on correct documentation. A guard
 * that cries wolf gets disabled, so the rule is narrowed to what it can prove: if `svix` were dropped
 * from the repo while still claimed here, this test would not catch it.
 *
 * The narrowing costs nothing against the observed defect class — all three stale claims that motivated
 * this guard (`@auth0/nextjs-auth0`, `react-native-auth0`, `jwks-rsa`) are scoped or hyphenated.
 */
function claimedPackages(): string[] {
    const sections: string[] = [];
    const active = agentsMd.match(/## Active Technologies([\s\S]*?)(?=\n## )/);

    if (active?.[1] !== undefined) {
        sections.push(active[1]);
    }

    const recent = agentsMd.match(/## Recent Changes([\s\S]*?)(?=\n<!--|$)/);

    if (recent?.[1] !== undefined) {
        sections.push(recent[1]);
    }

    const tokens = new Set<string>();

    for (const section of sections) {
        for (const match of section.matchAll(/`([^`]+)`/g)) {
            const token = match[1];

            if (token === undefined) {
                continue;
            }

            const wellFormed =
                /^(@[a-z0-9][a-z0-9-]*\/)?[a-z0-9][a-z0-9-]*$/.test(token) &&
                !token.includes('_') &&
                !token.includes('.');
            // Scoped or hyphenated only — see the limitation note above.
            const unambiguous = token.startsWith('@') || token.includes('-');

            if (wellFormed && unambiguous) {
                tokens.add(token);
            }
        }
    }

    return [...tokens].sort();
}

/**
 * ADR filenames flagged as deliberate decisions a reviewer must not advise reverting. CLAUDE.md lists each decision in
 * one line; the full entries, which cite the ADR files, moved to `docs/architecture/deliberateDecisions.md`
 * (2026-11-13). Both are read, so a citation in either place is checked.
 */
function deliberateAdrs(): string[] {
    const register = ['CLAUDE.md', 'docs/architecture/deliberateDecisions.md']
        .map((file) => readFileSync(path.join(repoRoot, file), 'utf8'))
        .join('\n');
    const cited = new Set<string>();

    for (const match of register.matchAll(/decisions\/(\d{4}-[a-z0-9-]+)\.md/g)) {
        if (match[1] !== undefined) {
            cited.add(match[1]);
        }
    }

    return [...cited].sort();
}

const universe = dependencyUniverse();
const claimed = claimedPackages();
const adrs = deliberateAdrs();

describe('AI-reviewer context files are accurate', () => {
    it('finds tech claims and ADRs to check (the guard is not vacuously passing)', () => {
        expect(claimed.length).toBeGreaterThan(5);
        expect(adrs.length).toBeGreaterThan(5);
        expect(universe.size).toBeGreaterThan(50);
    });

    it('links to each authoritative source for on-demand guidance', () => {
        for (const target of [
            'CLAUDE.md',
            'docs/CODING_STANDARDS.md',
            'docs/engineering/ENGINEERING_EXCELLENCE.md',
            'docs/architecture/decisions/',
            'specs/governance-rules.md',
        ]) {
            expect(agentsMd, `AGENTS.md must link to ${target}`).toContain(`](${target})`);
            expect(existsSync(path.join(repoRoot, target)), `${target} must exist`).toBe(true);
        }
    });

    it('every technology AGENTS.md claims actually resolves in a workspace manifest', () => {
        const absent = claimed.filter((pkg) => !universe.has(pkg));

        expect(
            absent,
            `AGENTS.md claims package(s) that exist nowhere in this repo's dependency graph: ` +
                `${absent.join(', ')}. Review bots ingest this file as authoritative context, so a stale ` +
                `claim becomes an instruction — a bot told the repo uses Auth0 will propose Auth0 wiring ` +
                `for a Clerk codebase. Remove or correct the claim.`,
        ).toEqual([]);
    });

    it('any Expo SDK major AGENTS.md names matches the installed one', () => {
        // Version ranges are deliberately NOT checked in general (`^6.39` vs `^6.39.4` are both true
        // and asserting on them would be brittle). The Expo SDK MAJOR is the exception: it selects a
        // whole API surface, and a stale "Expo 53+" line tells a bot to reach for SDK-53 APIs on an
        // SDK-57 app. That exact confusion fed the wrong expo plugin to Gradle and cost a full task.
        const claims = [...agentsMd.matchAll(/Expo\s+(\d+)/g)].map((match) => match[1]);

        if (claims.length === 0) {
            return;
        }

        const mobileManifest = JSON.parse(
            readFileSync(path.join(repoRoot, 'packages/apps/commise/mobile/package.json'), 'utf8'),
        );
        const declared: string = mobileManifest.dependencies?.expo ?? '';
        const installedMajor = declared.match(/(\d+)/)?.[1];
        expect(installedMajor, 'could not read the expo major from the mobile manifest').toBeDefined();

        const wrong = [...new Set(claims)].filter((major) => major !== installedMajor);
        expect(
            wrong,
            `AGENTS.md names Expo SDK ${wrong.join('/')} but the mobile app declares expo ${declared} ` +
                `(major ${installedMajor}). A stale SDK major points bots at the wrong API surface.`,
        ).toEqual([]);
    });

    it('AGENTS.md does not assert the pre-cutover path-routing form as current (ADR-0001)', () => {
        // The cutover made per-PR SUBDOMAINS the real addressing form; the path form 404s by design.
        // A context file asserting the inverse actively directs bots to "fix" that deliberate 404.
        expect(
            /NOT\s+per-PR\s+subdomains/i.test(agentsMd),
            'AGENTS.md asserts "NOT per-PR subdomains", the exact inverse of ADR-0001 since the ' +
                '2026-07-13 cutover. Previews live at pr-{N}.sandbox.commise.app and the ' +
                'sandbox.commise.app/pr-{N} path form 404s BY DESIGN.',
        ).toBe(false);

        // If the file discusses sandbox addressing at all, it must name the form that is actually live.
        if (/sandbox\.commise\.app/.test(agentsMd)) {
            expect(
                /pr-\{N\}\.sandbox\.commise\.app/.test(agentsMd),
                'AGENTS.md discusses sandbox addressing but never names the live subdomain form ' +
                    '(pr-{N}.sandbox.commise.app). Name it explicitly, or a bot will infer the path form.',
            ).toBe(true);
        }
    });

    it('every deliberate ADR referenced by CLAUDE.md exists for on-demand reading', () => {
        const missing = adrs.filter(
            (adr) => !existsSync(path.join(repoRoot, 'docs/architecture/decisions', `${adr}.md`)),
        );

        expect(
            missing,
            `CLAUDE.md or the deliberate-decisions register points to missing ADRs: ${missing.join(', ')}`,
        ).toEqual([]);
    });

    it('each path-scoped instruction file declares an applyTo glob', () => {
        if (!existsSync(instructionsDir)) {
            return;
        }

        const files = readdirSync(instructionsDir).filter((entry) => entry.endsWith('.instructions.md'));

        const malformed = files.filter((file) => {
            const body = readFileSync(path.join(instructionsDir, file), 'utf8');
            const frontmatter = body.match(/^---\n([\s\S]*?)\n---/);

            if (frontmatter?.[1] === undefined) {
                return true;
            }

            // `applyTo` is what scopes the instructions to paths; without it the file either applies
            // nowhere or everywhere, and per-path ADR binding silently stops working.
            return !/^applyTo:\s*\S+/m.test(frontmatter[1]);
        });

        expect(
            malformed,
            `.github/instructions files missing a valid applyTo frontmatter glob: ${malformed.join(', ')}`,
        ).toEqual([]);
    });
});

/**
 * CLAUDE.md keeps a one-line index of the deliberate decisions (`- **DDnn.** <title> (ADR-nnnn)`). Each title is the
 * bold lead of the same `## DDnn` entry in `docs/architecture/deliberateDecisions.md`, so the two copies are compared:
 * an edit to one lead that misses the other is what this reports. The trailing ADR tag and full stop are not part of
 * the title.
 * @returns one message per DD number whose index line and register lead differ, or that is missing from either file
 */
function decisionTitleMismatches(claudeMd: string, register: string): string[] {
    const title = (text: string): string =>
        text
            .replace(/\(ADR-[^)]*\)\.?$/u, '')
            .trimEnd()
            .replace(/\.$/u, '')
            .trim();
    const indexLines = [...claudeMd.matchAll(/^- \*\*(DD\d+)\.\*\* (.+)$/gmu)].map(
        ([, number = '', text = '']) => [number, title(text)] as const,
    );
    const sections = register.split(/^## (DD\d+)\s*$/mu);
    const leads = new Map<string, string>();

    for (let at = 1; at < sections.length; at += 2) {
        const lead = /^- \*\*(.+?)\*\*/mu.exec(sections[at + 1] ?? '')?.[1];

        leads.set(sections[at] ?? '', title(lead ?? ''));
    }

    const counted = new Map<string, number>();

    for (const [number] of indexLines) {
        counted.set(number, (counted.get(number) ?? 0) + 1);
    }

    const problems = [...counted].filter(([, times]) => times > 1).map(([number]) => `${number} is listed twice`);

    for (const [number, indexTitle] of indexLines) {
        if (!leads.has(number)) {
            problems.push(`${number} is in CLAUDE.md but has no entry in the register`);
        } else if (leads.get(number) !== indexTitle) {
            problems.push(`${number} reads differently in CLAUDE.md and in the register`);
        }
    }

    for (const number of leads.keys()) {
        if (!counted.has(number)) {
            problems.push(`${number} is in the register but not in the CLAUDE.md index`);
        }
    }

    return problems;
}

describe('the CLAUDE.md decision index matches the register', () => {
    const claudeMd = readFileSync(path.join(repoRoot, 'CLAUDE.md'), 'utf8');
    const register = readFileSync(path.join(repoRoot, 'docs/architecture/deliberateDecisions.md'), 'utf8');

    it('has the same DD numbers and titles in both files', () => {
        expect(decisionTitleMismatches(claudeMd, register)).toEqual([]);
    });

    it('finds the index lines (the check is not vacuously passing)', () => {
        expect(claudeMd.match(/^- \*\*DD\d+\.\*\*/gmu)?.length ?? 0).toBeGreaterThan(30);
    });

    it('fails when one title is edited in CLAUDE.md only', () => {
        const edited = claudeMd.replace('The calorie lookup NEVER suspends', 'The calorie lookup sometimes suspends');

        expect(edited).not.toBe(claudeMd);
        expect(decisionTitleMismatches(edited, register)).toEqual([
            'DD36 reads differently in CLAUDE.md and in the register',
        ]);
    });

    it('fails when one title is edited in the register only', () => {
        const edited = register.replace('Per-stage VPC CIDRs', 'Per-stage network ranges');

        expect(edited).not.toBe(register);
        expect(decisionTitleMismatches(claudeMd, edited)).toEqual([
            'DD02 reads differently in CLAUDE.md and in the register',
        ]);
    });

    it('fails on a missing DD number and on a duplicated one', () => {
        const missing = claudeMd.replace(/^- \*\*DD14\.\*\* .*\n/mu, '');
        const duplicated = claudeMd.replace(/^(- \*\*DD14\.\*\* .*\n)/mu, '$1$1');

        expect(decisionTitleMismatches(missing, register)).toEqual([
            'DD14 is in the register but not in the CLAUDE.md index',
        ]);
        expect(decisionTitleMismatches(duplicated, register)).toEqual(['DD14 is listed twice']);
    });
});
